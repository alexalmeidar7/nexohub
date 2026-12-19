using System.Diagnostics;
using System.Net;
using System.Net.Http;

namespace HouseMix.OfflineFirst.Transport;

/// <summary>
/// Starts and supervises the loopback-only House Mix local API as a child process.
/// The caller supplies the local PostgreSQL connection string; it is passed only
/// through the child process environment and is never included in diagnostics.
/// This is a Windows Desktop integration primitive, not a LAN server.
/// </summary>
public sealed class LocalApiHostManager : IAsyncDisposable
{
    private readonly LocalApiHostOptions _options;
    private readonly HttpClient _healthClient;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private Process? _process;
    private bool _disposed;

    public LocalApiHostManager(LocalApiHostOptions options)
    {
        _options = options ?? throw new ArgumentNullException(nameof(options));
        _options.Validate();
        _healthClient = new HttpClient(new HttpClientHandler
        {
            AllowAutoRedirect = false,
            UseProxy = false
        })
        {
            Timeout = TimeSpan.FromSeconds(2)
        };
    }

    public bool IsRunning => _process is { HasExited: false };

    public async Task StartAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            if (IsRunning)
                throw new InvalidOperationException("The House Mix local API host is already running.");

            if (!File.Exists(_options.NodeExecutablePath))
                throw new FileNotFoundException("The configured Node.js runtime was not found.", _options.NodeExecutablePath);
            if (!File.Exists(_options.ServerScriptPath))
                throw new FileNotFoundException("The House Mix local API entry point was not found.", _options.ServerScriptPath);
            if (!Directory.Exists(_options.WorkingDirectory))
                throw new DirectoryNotFoundException("The House Mix local API working directory was not found.");

            var startInfo = new ProcessStartInfo
            {
                FileName = _options.NodeExecutablePath,
                WorkingDirectory = _options.WorkingDirectory,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            startInfo.ArgumentList.Add(_options.ServerScriptPath);
            startInfo.Environment["DATABASE_URL"] = _options.DatabaseUrl;
            foreach (var key in new[] { "HOUSEMIX_ACCESS_CONFIG", "HOUSEMIX_ACCESS_UNLOCK", "HOUSEMIX_ACCESS_TENANT" })
                startInfo.Environment.Remove(key);
            if (OperatingSystem.IsWindows())
            {
                try
                {
                    var binding = StationAccessStore.Read();
                    if (binding != null)
                    {
                        startInfo.Environment["HOUSEMIX_ACCESS_CONFIG"] = binding.Vault;
                        startInfo.Environment["HOUSEMIX_ACCESS_UNLOCK"] = binding.Password;
                        startInfo.Environment["HOUSEMIX_ACCESS_TENANT"] = binding.Tenant.ToString();
                    }
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or
                    System.Security.Cryptography.CryptographicException or System.Text.Json.JsonException)
                {
                    Console.Error.WriteLine("access_binding_unavailable");
                }
            }
            startInfo.Environment["HOUSEMIX_API_HOST"] = "127.0.0.1";
            startInfo.Environment["HOUSEMIX_API_PORT"] = _options.Port.ToString(
                System.Globalization.CultureInfo.InvariantCulture);
            // Do not inherit a caller-provided LAN override into the child process.
            startInfo.Environment.Remove("HOUSEMIX_ALLOW_LAN");
            startInfo.Environment.Remove("HOUSEMIX_SNAPSHOT_LAN_CERT_PEM");
            startInfo.Environment.Remove("HOUSEMIX_SNAPSHOT_LAN_KEY_PEM");
            if (_options.Lan is { } lan)
            {
                startInfo.Environment["HOUSEMIX_SNAPSHOT_LAN_APPROVED"] = "true";
                startInfo.Environment["HOUSEMIX_SNAPSHOT_LAN_HOST"] = lan.Address;
                startInfo.Environment["HOUSEMIX_SNAPSHOT_LAN_CIDRS"] = lan.Cidr;
                startInfo.Environment.Remove("HOUSEMIX_SNAPSHOT_LAN_CERT_FILE");
                startInfo.Environment.Remove("HOUSEMIX_SNAPSHOT_LAN_KEY_FILE");
                startInfo.Environment["HOUSEMIX_SNAPSHOT_LAN_CERT_PEM"] = lan.Certificate;
                startInfo.Environment["HOUSEMIX_SNAPSHOT_LAN_KEY_PEM"] = lan.PrivateKey;
                startInfo.Environment["HOUSEMIX_ENABLE_LOCAL_PROGRAMS"] = "true";
                startInfo.Environment["HOUSEMIX_ENABLE_LOCAL_MUSIC"] = "true";
                startInfo.Environment["HOUSEMIX_PROGRAMS_LAN_APPROVED"] = "true";
                startInfo.Environment["HOUSEMIX_MUSIC_LAN_APPROVED"] = "true";
                startInfo.Environment["HOUSEMIX_LAN_WORKSTATION_ENROLLMENT_APPROVED"] = "true";
            }
            startInfo.Environment.TryGetValue("HOUSEMIX_BACKUP_CYCLE_APPROVED", out var backupSetting);
            if (_options.Backup is { } backup && backupSetting != "false")
            {
                startInfo.Environment["HOUSEMIX_BACKUP_CYCLE_APPROVED"] = "true";
                startInfo.Environment["HOUSEMIX_BACKUP_TENANT_ID"] = backup.TenantId.ToString();
                startInfo.Environment["HOUSEMIX_BACKUP_KEY"] = backup.Key;
                startInfo.Environment["HOUSEMIX_PG_DUMP"] = backup.PgDumpPath;
                startInfo.Environment["HOUSEMIX_DB_BACKUP_MAX_BYTES"] = LocalBackupConfiguration.MaximumBytes.ToString(
                    System.Globalization.CultureInfo.InvariantCulture);
            }

            var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
            if (!process.Start())
            {
                process.Dispose();
                throw new InvalidOperationException("The House Mix local API process could not be started.");
            }

            _process = process;
            // Drain both pipes to avoid a child process blocking when its output buffers fill.
            _ = process.StandardOutput.BaseStream.CopyToAsync(Stream.Null);
            _ = process.StandardError.BaseStream.CopyToAsync(Stream.Null);

            var healthUri = new Uri($"http://127.0.0.1:{_options.Port}/health");
            var startup = Stopwatch.StartNew();
            while (startup.Elapsed < _options.EffectiveStartupTimeout)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (process.HasExited)
                    throw new InvalidOperationException(
                        $"The House Mix local API exited during startup (exit code {process.ExitCode}).");

                try
                {
                    using var response = await _healthClient.GetAsync(
                        healthUri, cancellationToken).ConfigureAwait(false);
                    if (response.StatusCode == HttpStatusCode.OK &&
                        response.Headers.TryGetValues("X-HouseMix-Local-Process", out var values) &&
                        values.SequenceEqual([process.Id.ToString(System.Globalization.CultureInfo.InvariantCulture)]) &&
                        !process.HasExited)
                        return;
                }
                catch (HttpRequestException)
                {
                    // The loopback listener may not be ready yet.
                }
                catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
                {
                    // A single health probe timed out; continue within the bounded startup window.
                }

                await Task.Delay(TimeSpan.FromMilliseconds(250), cancellationToken).ConfigureAwait(false);
            }

            throw new TimeoutException("The House Mix local API did not become healthy before the startup timeout.");
        }
        catch
        {
            StopChildProcess();
            throw;
        }
        finally
        {
            _gate.Release();
        }
    }

    public Task WaitForExitAsync(CancellationToken cancellationToken = default)
    {
        var process = _process ?? throw new InvalidOperationException("The House Mix local API has not started.");
        return process.WaitForExitAsync(cancellationToken);
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed) return;
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            if (_disposed) return;
            _disposed = true;
            StopChildProcess();
            _healthClient.Dispose();
        }
        finally
        {
            _gate.Release();
            _gate.Dispose();
        }
    }

    private void StopChildProcess()
    {
        var process = _process;
        _process = null;
        if (process is null) return;

        try
        {
            if (!process.HasExited)
                process.Kill(entireProcessTree: true);
            process.WaitForExit(5000);
        }
        catch (InvalidOperationException)
        {
            // The child exited between the state check and the stop request.
        }
        catch (System.ComponentModel.Win32Exception)
        {
            // The operating system has already terminated or detached the child.
        }
        finally
        {
            process.Dispose();
        }
    }
}

public sealed record LocalApiHostOptions(
    string NodeExecutablePath,
    string ServerScriptPath,
    string WorkingDirectory,
    string DatabaseUrl,
    int Port = 8787,
    TimeSpan? StartupTimeout = null,
    LocalBackupConfiguration? Backup = null,
    StationLanBinding? Lan = null)
{
    public TimeSpan EffectiveStartupTimeout => StartupTimeout ?? TimeSpan.FromSeconds(20);

    public void Validate()
    {
        if (string.IsNullOrWhiteSpace(NodeExecutablePath) || !Path.IsPathFullyQualified(NodeExecutablePath))
            throw new ArgumentException("Node.js executable path must be absolute.", nameof(NodeExecutablePath));
        if (string.IsNullOrWhiteSpace(ServerScriptPath) || !Path.IsPathFullyQualified(ServerScriptPath))
            throw new ArgumentException("API server script path must be absolute.", nameof(ServerScriptPath));
        if (string.IsNullOrWhiteSpace(WorkingDirectory) || !Path.IsPathFullyQualified(WorkingDirectory))
            throw new ArgumentException("API working directory must be absolute.", nameof(WorkingDirectory));
        if (!Uri.TryCreate(DatabaseUrl, UriKind.Absolute, out var databaseUri) ||
            (databaseUri.Scheme is not ("postgres" or "postgresql")) ||
            string.IsNullOrWhiteSpace(databaseUri.Host))
            throw new ArgumentException("A valid PostgreSQL connection URL is required.", nameof(DatabaseUrl));
        if (Port is < 1024 or > 65535)
            throw new ArgumentOutOfRangeException(nameof(Port), "The local API port must be between 1024 and 65535.");
        if (EffectiveStartupTimeout < TimeSpan.FromSeconds(2) ||
            EffectiveStartupTimeout > TimeSpan.FromMinutes(1))
            throw new ArgumentOutOfRangeException(nameof(StartupTimeout),
                "Startup timeout must be between 2 and 60 seconds.");
    }
}
