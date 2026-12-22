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

    public async Task StartAsync(CancellationToken cancellationToken = default)
    {
        RequireInitializedCluster();
        var running = await RunAsync("pg_ctl", ["-D", DataDirectory, "status"], TimeSpan.FromSeconds(5), cancellationToken);
        if (running != 0 && running != 3) throw new InvalidOperationException("Managed PostgreSQL status is unavailable.");
        var port = Port.ToString(CultureInfo.InvariantCulture);
        if (running == 3)
        {
            var seconds = ((int)StartWait.TotalSeconds).ToString(CultureInfo.InvariantCulture);
            await RequireSuccessAsync("pg_ctl", [
                "-D", DataDirectory, "-l", Path.Combine(_root, "postgres.log"), "-w", "-t", seconds,
                "-o", $"-h 127.0.0.1 -p {port}", "start"
            ], StartWait + TimeSpan.FromSeconds(5), cancellationToken);
        }
        // Running is not the same as ready: a server that is still starting or recovering refuses connections.
        // Wait for it instead of failing (and never stop it: stopping would restart the recovery).
        await WaitUntilAcceptingAsync(
            async token => await RunAsync("pg_isready", ["-h", "127.0.0.1", "-p", port, "-t", "5"], TimeSpan.FromSeconds(10), token),
            StartWait, TimeSpan.FromSeconds(1), cancellationToken);
    }

    /// <summary>Polls until <paramref name="probe"/> returns 0 (pg_isready: accepting connections), up to <paramref name="limit"/>.</summary>
    internal static async Task WaitUntilAcceptingAsync(Func<CancellationToken, Task<int>> probe, TimeSpan limit, TimeSpan interval,
        CancellationToken cancellationToken, Func<TimeSpan, CancellationToken, Task>? delay = null, Func<DateTime>? clock = null)
    {
        delay ??= Task.Delay;
        clock ??= () => DateTime.UtcNow;
        var until = clock() + limit;
        while (true)
        {
            if (await probe(cancellationToken) == 0) return;
            if (clock() >= until)
                throw new InvalidOperationException("Managed PostgreSQL did not accept connections within 90 s.");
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
