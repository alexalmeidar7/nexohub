using System.Text;
using System.Diagnostics;
using System.Globalization;

namespace HouseMix.OfflineFirst.Transport;

public sealed class ManagedPostgres
{
    public const int DefaultPort = 55433;
    private readonly string _root;
    private readonly string _bin;

    public ManagedPostgres(string runtimeDirectory, string? profileDirectory = null, int port = DefaultPort)
    {
        if (!Path.IsPathFullyQualified(runtimeDirectory) || port is < 1024 or > 65535)
            throw new ArgumentException("Invalid managed PostgreSQL configuration.");
        var account = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HouseMix", "OfflineFirst");
        var selection = Path.Combine(account, "activation-path.json");
        if (profileDirectory is null && File.Exists(selection))
        {
            using var config = System.Text.Json.JsonDocument.Parse(File.ReadAllBytes(selection));
            var chosen = config.RootElement.GetProperty("database").GetString();
            if (string.IsNullOrWhiteSpace(chosen) || !Path.IsPathFullyQualified(chosen) ||
                new DriveInfo(chosen).DriveType != DriveType.Fixed || !Directory.Exists(chosen))
                throw new InvalidOperationException("Local storage unavailable.");
            if (Directory.Exists(Path.Combine(account, "managed-postgres")) &&
                !String.Equals(Path.GetFullPath(chosen), account, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Existing cluster must not be relocated.");
            profileDirectory = chosen;
        }
        _root = Path.Combine(profileDirectory ?? account, "managed-postgres");
        _bin = Path.Combine(runtimeDirectory, "bin");
        Port = port;
    }

    public int Port { get; }
    public string DataDirectory => Path.Combine(_root, "data");
    public string PgDumpPath => Path.Combine(_bin, "pg_dump.exe");
    public string PendingAdminPath => Path.Combine(_root, "setup-admin.bin");
    public string PendingRuntimePath => Path.Combine(_root, "setup-runtime.bin");
    public bool IsInitialized => File.Exists(Path.Combine(DataDirectory, "PG_VERSION"));

    public FileStream AcquireSetupLock()
    {
        Directory.CreateDirectory(_root);
        RejectJunction(_root);
        return File.Open(Path.Combine(_root, "setup.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
    }

    public async Task InitializeAsync(string password, CancellationToken cancellationToken = default)
    {
        RequireTool("pg_ctl");
        RequireTool("postgres");
        RejectJunction(_root);
        if (Directory.Exists(DataDirectory) || File.Exists(DataDirectory))
            throw new InvalidOperationException("Managed PostgreSQL data already exists.");
        var pending = Path.Combine(_root, "init-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(pending);
        var passfile = Path.Combine(pending, "password");
        var stagedData = Path.Combine(pending, "data");
        try
        {
            await File.WriteAllTextAsync(passfile, password + Environment.NewLine, cancellationToken);
            await RequireSuccessAsync("initdb", [
                "-D", stagedData, "-U", "postgres", "--encoding=UTF8", "--no-locale",
                "--auth=scram-sha-256", "--pwfile=" + passfile
            ], TimeSpan.FromMinutes(2), cancellationToken);
            if (File.ReadAllText(Path.Combine(stagedData, "PG_VERSION")).Trim() != "17")
                throw new InvalidOperationException("Bundled PostgreSQL major version is incompatible.");
            Directory.Move(stagedData, DataDirectory);
        }
        finally
        {
            if (File.Exists(passfile)) File.Delete(passfile);
        }
    }

    /// <summary>How long a PostgreSQL that is starting or replaying its journal (after a power cut) is waited for.</summary>
    public static readonly TimeSpan StartWait = TimeSpan.FromSeconds(90);

    /// <summary>Past <see cref="StartWait"/>, the wait goes on while the server log keeps advancing within this window.</summary>
    public static readonly TimeSpan QuietLimit = TimeSpan.FromSeconds(30);

    public string LogPath => Path.Combine(_root, "postgres.log");

    public async Task StartAsync(CancellationToken cancellationToken = default, Action? onProgress = null)
    {
        RequireInitializedCluster();
        var running = await RunAsync("pg_ctl", ["-D", DataDirectory, "status"], TimeSpan.FromSeconds(5), cancellationToken);
        if (running != 0 && running != 3) throw new InvalidOperationException("Managed PostgreSQL status is unavailable.");
        var port = Port.ToString(CultureInfo.InvariantCulture);
        if (running == 3)
        {
            // Launch only: the wait below follows the log, reports progress and never stops the server.
            await RequireSuccessAsync("pg_ctl", [
                "-D", DataDirectory, "-l", LogPath, "-W",
                "-o", $"-h 127.0.0.1 -p {port}", "start"
            ], TimeSpan.FromSeconds(20), cancellationToken);
        }
        // Running is not the same as ready: a server that is still starting or recovering refuses connections.
        // Wait for it instead of failing (and never stop it: stopping would restart the recovery).
        await WaitUntilAcceptingAsync(
            async token => await RunAsync("pg_isready", ["-h", "127.0.0.1", "-p", port, "-t", "5"], TimeSpan.FromSeconds(10), token),
            StartWait, TimeSpan.FromSeconds(1), cancellationToken, progress: LogMarker, onProgress: onProgress,
            alive: async token => await RunAsync("pg_ctl", ["-D", DataDirectory, "status"], TimeSpan.FromSeconds(5), token) == 0);
    }

    // Count of server log lines that show real work (redo progress, checkpoints, state changes). Not counted:
    // the connections refused while it is not ready (our own pg_isready probes cause them every second) and the
    // idle "waiting for WAL" line a standby repeats forever; otherwise a server that will never be ready would
    // look busy. The log is read incrementally from where the last call stopped.
    private long _logOffset, _logProgress;
    private string _logRest = "";
    private long LogMarker()
    {
        try
        {
            using var stream = new FileStream(LogPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            if (stream.Length < _logOffset) { _logOffset = 0; _logRest = ""; }
            stream.Seek(_logOffset, SeekOrigin.Begin);
            using var reader = new StreamReader(stream, new UTF8Encoding(false));
            var text = _logRest + reader.ReadToEnd();
            _logOffset = stream.Length;
            var lines = text.Split('\n');
            _logRest = lines[^1];
            for (var i = 0; i < lines.Length - 1; i++)
                if (IsProgressLine(lines[i])) _logProgress++;
            return _logProgress;
        }
        catch (FileNotFoundException) { return _logProgress; }
        catch (DirectoryNotFoundException) { return _logProgress; }
        catch (IOException) { return _logProgress; }
        catch (UnauthorizedAccessException) { return _logProgress; }
    }

    internal static bool IsProgressLine(string line) =>
        line.Contains(" LOG: ", StringComparison.Ordinal)
        && !line.Contains("waiting for WAL to become available", StringComparison.Ordinal)
        && !line.Contains("connection received", StringComparison.Ordinal)
        && !line.Contains("connection authorized", StringComparison.Ordinal);

    /// <summary>
    /// Polls until <paramref name="probe"/> returns 0 (pg_isready: accepting connections). Gives up only after
    /// <paramref name="limit"/> and once <paramref name="progress"/> has not changed for <see cref="QuietLimit"/>.
    /// </summary>
    internal static async Task WaitUntilAcceptingAsync(Func<CancellationToken, Task<int>> probe, TimeSpan limit, TimeSpan interval,
        CancellationToken cancellationToken, Func<TimeSpan, CancellationToken, Task>? delay = null, Func<DateTime>? clock = null,
        Func<long>? progress = null, Action? onProgress = null, Func<CancellationToken, Task<bool>>? alive = null)
    {
        delay ??= Task.Delay;
        clock ??= () => DateTime.UtcNow;
        var started = clock();
        var marker = progress?.Invoke() ?? 0;
        var lastChange = started;
        for (var attempt = 1; ; attempt++)
        {
            if (await probe(cancellationToken) == 0) return;
            // A server that exited while starting (port taken, bad configuration) is reported at once.
            if (alive is not null && attempt % 5 == 0 && !await alive(cancellationToken))
                throw new InvalidOperationException("Managed PostgreSQL stopped while starting.");
            var now = clock();
            var current = progress?.Invoke() ?? marker;
            if (current != marker)
            {
                marker = current;
                lastChange = now;
                onProgress?.Invoke();
            }
            if (now - started >= limit && now - lastChange >= QuietLimit)
                throw new InvalidOperationException("Managed PostgreSQL did not accept connections within 90 s and its log stopped advancing.");
            await delay(interval, cancellationToken);
        }
    }

    public async Task StopAsync(CancellationToken cancellationToken = default)
    {
        RequireInitializedCluster();
        await RequireSuccessAsync("pg_ctl", [
            "-D", DataDirectory, "-m", "fast", "-w", "-t", "15", "stop"
        ], TimeSpan.FromSeconds(20), cancellationToken);
    }

    private void RequireInitializedCluster()
    {
        RejectJunction(_root);
        RejectJunction(DataDirectory);
        var version = Path.Combine(DataDirectory, "PG_VERSION");
        if (!IsInitialized || File.ReadAllText(version).Trim() != "17")
            throw new InvalidOperationException("Managed PostgreSQL cluster version is incompatible.");
    }

    private static void RejectJunction(string directory)
    {
        if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidOperationException("Managed PostgreSQL cannot follow a profile junction.");
    }

    private string RequireTool(string name)
    {
        var path = Path.Combine(_bin, name + ".exe");
        if (!File.Exists(path)) throw new FileNotFoundException("Bundled PostgreSQL executable unavailable.", path);
        return path;
    }

    private async Task RequireSuccessAsync(string name, string[] arguments, TimeSpan timeout, CancellationToken cancellationToken)
    {
        if (await RunAsync(name, arguments, timeout, cancellationToken) != 0)
            throw new InvalidOperationException($"Managed PostgreSQL command failed: {name}.");
    }

    private async Task<int> RunAsync(string name, string[] arguments, TimeSpan timeout, CancellationToken cancellationToken)
    {
        var options = new ProcessStartInfo(RequireTool(name))
        {
            WorkingDirectory = _bin, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
        };
        foreach (var argument in arguments) options.ArgumentList.Add(argument);
        foreach (var key in options.Environment.Keys.Where(key => key.StartsWith("PG", StringComparison.OrdinalIgnoreCase)).ToArray())
            options.Environment.Remove(key);
        using var process = Process.Start(options) ?? throw new InvalidOperationException("Could not start bundled PostgreSQL.");
        using var output = process.StandardOutput;
        using var errors = process.StandardError;
        _ = DrainAsync(output.BaseStream);
        _ = DrainAsync(errors.BaseStream);
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(timeout);
        try
        {
            await process.WaitForExitAsync(deadline.Token);
            return process.ExitCode;
        }
        catch (OperationCanceledException)
        {
            if (!process.HasExited) process.Kill();
            throw;
        }
    }

    private static async Task DrainAsync(Stream stream)
    {
        // On Windows the detached postmaster can inherit pg_ctl's pipe handles.
        // Read the output while pg_ctl runs, then close our end on its exit.
        try { await stream.CopyToAsync(Stream.Null); }
        catch (Exception exception) when (exception is ObjectDisposedException or IOException) { }
    }
}
