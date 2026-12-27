using System.Security.Cryptography;
using System.Net.NetworkInformation;
using HouseMix.OfflineFirst.Transport;

namespace HouseMix.OfflineFirst.Host;

internal static class Program
{
    private static async Task<int> Main()
    {
        if (!OperatingSystem.IsWindows())
        {
            Console.Error.WriteLine("HOUSEMIX_LOCAL_API_START_FAILED:windows_required");
            return 1;
        }

        using var shutdown = new CancellationTokenSource();
        Console.CancelKeyPress += (_, eventArgs) =>
        {
            eventArgs.Cancel = true;
            shutdown.Cancel();
        };
        _ = Task.Run(async () =>
        {
            while (await Console.In.ReadLineAsync().ConfigureAwait(false) is { } command)
            {
                if (command == "STOP")
                {
                    shutdown.Cancel();
                    return;
                }
            }
            shutdown.Cancel();
        });

        var clock = System.Diagnostics.Stopwatch.StartNew();
        var stage = "configuration";
        void Stage(string name)
        {
            // Startup timing per part, read by the Desktop (never contains data or secrets).
            Console.Out.WriteLine($"HOUSEMIX_LOCAL_API_STAGE:{name}:{clock.ElapsedMilliseconds}");
            Console.Out.Flush();
            clock.Restart();
        }
        LocalApiHostManager? running = null;
        try
        {
            var nodePath = RequiredPath("HOUSEMIX_LOCAL_API_NODE_PATH");
            var serverPath = RequiredPath("HOUSEMIX_LOCAL_API_SCRIPT_PATH");
            var workingDirectory = RequiredPath("HOUSEMIX_LOCAL_API_WORKING_DIRECTORY");
            var portText = Environment.GetEnvironmentVariable("HOUSEMIX_LOCAL_API_PORT");
            var port = string.IsNullOrWhiteSpace(portText)
                ? 8787
                : int.Parse(portText, System.Globalization.CultureInfo.InvariantCulture);

            // The database URL is never accepted from environment variables or command-line arguments.
            stage = "credential";
            var credentialStore = new LocalDatabaseCredentialStore();
            var databaseUrl = await credentialStore.LoadAsync(shutdown.Token).ConfigureAwait(false);
            if (string.IsNullOrWhiteSpace(databaseUrl))
                throw new InvalidOperationException("Local database has not been provisioned.");
            Stage("credential");
            stage = "storage";
            var managed = new ManagedPostgres(Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "postgres")));
            if (new Uri(databaseUrl).Port == ManagedPostgres.DefaultPort && managed.IsInitialized)
            {
                using var setupLock = managed.AcquireSetupLock();
                stage = "postgres";
                // While PostgreSQL recovers its log advances: tell the Desktop so it keeps waiting (never stops it).
                var lastProgress = System.Diagnostics.Stopwatch.StartNew();
                await managed.StartAsync(shutdown.Token, () =>
                {
                    if (lastProgress.Elapsed < TimeSpan.FromSeconds(5)) return;
                    lastProgress.Restart();
                    Console.Out.WriteLine("HOUSEMIX_LOCAL_API_PROGRESS:postgres");
                    Console.Out.Flush();
                }).ConfigureAwait(false);
                Stage("postgres");
                stage = "schema";
                await ManagedSchemaUpgrade.ApplyAsync(databaseUrl, shutdown.Token).ConfigureAwait(false);
                Stage("schema");
                if (Environment.GetEnvironmentVariable("HOUSEMIX_ENABLE_LOCAL_INTERACTIVITY") is null)
                    Environment.SetEnvironmentVariable("HOUSEMIX_ENABLE_LOCAL_INTERACTIVITY", "true");
            }

            LocalBackupConfiguration? backup = null;
            try
            {
                backup = await new LocalBackupCredentialStore().LoadAsync(shutdown.Token).ConfigureAwait(false);
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or
                                              CryptographicException or System.Text.Json.JsonException or ArgumentException)
            {
                Console.Error.WriteLine("HOUSEMIX_LOCAL_BACKUP_CONFIG_UNAVAILABLE");
            }
            var stationLan = StationLanIdentity.ForCurrentUser();
            async Task<StationLanBinding?> CheckLanAsync()
            {
                try
                {
                    return await stationLan.BindAsync(nodePath, port).ConfigureAwait(false);
                }
                catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or CryptographicException or NetworkInformationException)
                {
                    Console.Error.WriteLine($"HOUSEMIX_LOCAL_LAN_CONFIG_UNAVAILABLE {exception.GetType().Name} 0x{exception.HResult:X8}");
                    return null;
                }
            }
            stage = "lan";
            var lan = await CheckLanAsync().ConfigureAwait(false);
            Stage("lan");
            stage = "api";
            var options = new LocalApiHostOptions(nodePath, serverPath, workingDirectory, databaseUrl, port, Backup: backup, Lan: lan);
            await using var manager = new LocalApiHostManager(options);
            running = manager;
            await manager.StartAsync(shutdown.Token).ConfigureAwait(false);
            Stage("api");

            Console.Out.WriteLine("HOUSEMIX_LOCAL_API_READY");
            Console.Out.Flush();

            try
            {
                var exited = manager.WaitForExitAsync(shutdown.Token);
                while (!exited.IsCompleted)
                {
                    var nextCheck = Task.Delay(TimeSpan.FromSeconds(30), shutdown.Token);
                    if (await Task.WhenAny(exited, nextCheck).ConfigureAwait(false) == exited) break;
                    shutdown.Token.ThrowIfCancellationRequested();
                    var current = await CheckLanAsync().ConfigureAwait(false);
                    if (current != lan)
                    {
                        Console.Error.WriteLine("HOUSEMIX_LOCAL_LAN_INTERFACE_CHANGED");
                        return 1;
                    }
                }
                await exited.ConfigureAwait(false);
                foreach (var line in manager.RecentErrorOutput) Console.Error.WriteLine(line);
                Console.Error.WriteLine("HOUSEMIX_LOCAL_API_EXITED");
                return 1;
            }
            catch (OperationCanceledException) when (shutdown.IsCancellationRequested)
            {
                // Normal shutdown requested by the Desktop process or Ctrl+C.
            }
            return 0;
        }
        catch (OperationCanceledException) when (shutdown.IsCancellationRequested)
        {
            return 0;
        }
        catch (Exception exception)
        {
            // The local API's own error lines (without the database URL) explain most failures.
            if (running is not null)
                foreach (var line in running.RecentErrorOutput) Console.Error.WriteLine(line);
            Console.Error.WriteLine($"HOUSEMIX_LOCAL_API_STAGE_FAILED:{stage}:{exception.GetType().Name}");
            Console.Error.WriteLine($"HOUSEMIX_LOCAL_API_FAILURE_REASON:{Reason(exception)}");
            Console.Error.WriteLine($"HOUSEMIX_LOCAL_API_START_FAILED:{Classify(exception, stage, running)}");
            return 1;
        }
    }

    private static string RequiredPath(string name)
    {
        var value = Environment.GetEnvironmentVariable(name);
        if (string.IsNullOrWhiteSpace(value) || !Path.IsPathFullyQualified(value))
            throw new InvalidOperationException($"{name} must be an absolute path.");
        return value;
    }

    // The real cause for the station log: one line, no connection string, no control characters.
    private static string Reason(Exception exception)
    {
        var text = $"{exception.GetType().Name}: {exception.Message}";
        if (exception.InnerException is { } inner) text += $" <- {inner.GetType().Name}: {inner.Message}";
        text = System.Text.RegularExpressions.Regex.Replace(text, @"postgres(?:ql)?://\S+", "postgres://***");
        text = System.Text.RegularExpressions.Regex.Replace(text, @"(?i)(password|pwd)\s*=\s*[^;\s]+", "$1=***");
        text = new string(text.Select(c => char.IsControl(c) ? ' ' : c).ToArray());
        return text.Length > 400 ? text[..400] : text;
    }

    private static string Classify(Exception exception, string stage, LocalApiHostManager? running)
    {
        if (stage == "postgres") return "postgres_start_failed";
        if (stage == "schema") return "schema_upgrade_failed";
        if (stage == "storage" && exception is InvalidOperationException) return "storage_unavailable";
        if (stage == "api" && running is not null && running.RecentErrorOutput.Any(line => line.Contains("EADDRINUSE", StringComparison.Ordinal)))
            return "port_in_use";
        return Classify(exception);
    }

    private static string Classify(Exception exception) => exception switch
    {
        FileNotFoundException => "runtime_file_missing",
        DirectoryNotFoundException => "runtime_directory_missing",
        TimeoutException => "health_check_timeout",
        CryptographicException => "credential_unavailable",
        ArgumentException => "invalid_configuration",
        InvalidOperationException => "database_not_provisioned",
        _ => "host_startup_error"
    };
}
