using System.Diagnostics;
using HouseMix.OfflineFirst.Transport;
using Xunit;

namespace HouseMix.OfflineFirst.Transport.Tests;

public sealed class ManagedPostgresTests
{
    [Fact]
    public async Task InitializesAndRestartsOnlyItsOwnCluster()
    {
        var runtime = Environment.GetEnvironmentVariable("HOUSEMIX_TEST_POSTGRES_RUNTIME");
        if (!OperatingSystem.IsWindows() || string.IsNullOrWhiteSpace(runtime)) return;
        var profile = Directory.CreateTempSubdirectory("housemix-managed-postgres-test-");
        const int port = 55434;
        var postgres = new ManagedPostgres(runtime, profile.FullName, port);
        using var setup = postgres.AcquireSetupLock();
        var secret = Guid.NewGuid().ToString("N");
        Assert.False(postgres.IsInitialized);
        await postgres.InitializeAsync(secret);
        var started = false;
        try
        {
            Assert.True(postgres.IsInitialized);
            await Assert.ThrowsAsync<InvalidOperationException>(() => postgres.InitializeAsync(secret));
            await postgres.StartAsync();
            started = true;
            await AssertLoopbackAndClusterAsync(runtime, postgres, secret);
            await postgres.StopAsync();
            started = false;
            await postgres.StartAsync();
            started = true;
            await AssertLoopbackAndClusterAsync(runtime, postgres, secret);
        }
        finally
        {
            if (started) await postgres.StopAsync();
        }
    }

    [Fact]
    public async Task Waits_for_a_postgres_that_is_still_starting_for_40_s()
    {
        var now = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var probes = 0;
        await ManagedPostgres.WaitUntilAcceptingAsync(_ => { probes++; return Task.FromResult(now < new DateTime(2026, 1, 1, 0, 0, 40, DateTimeKind.Utc) ? 1 : 0); },
            ManagedPostgres.StartWait, TimeSpan.FromSeconds(1), CancellationToken.None,
            (step, _) => { now += step; return Task.CompletedTask; }, () => now);
        Assert.Equal(41, probes);
    }

    [Fact]
    public async Task Gives_up_after_90_s_without_stopping_anything()
    {
        var now = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var start = now;
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => ManagedPostgres.WaitUntilAcceptingAsync(_ => Task.FromResult(1),
            ManagedPostgres.StartWait, TimeSpan.FromSeconds(1), CancellationToken.None,
            (step, _) => { now += step; return Task.CompletedTask; }, () => now));
        Assert.Contains("90 s", error.Message);
        Assert.Equal(TimeSpan.FromSeconds(90), now - start);
    }

    [Fact]
    public async Task Keeps_waiting_past_90_s_while_the_log_advances()
    {
        var start = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var now = start;
        var progressed = 0;
        // Recovery logs every 10 s and finishes at 200 s.
        await ManagedPostgres.WaitUntilAcceptingAsync(_ => Task.FromResult(now - start >= TimeSpan.FromSeconds(200) ? 0 : 1),
            ManagedPostgres.StartWait, TimeSpan.FromSeconds(1), CancellationToken.None,
            (step, _) => { now += step; return Task.CompletedTask; }, () => now,
            progress: () => (long)((now - start).TotalSeconds / 10), onProgress: () => progressed++);
        Assert.Equal(TimeSpan.FromSeconds(200), now - start);
        Assert.InRange(progressed, 19, 20);
    }

    [Fact]
    public async Task Gives_up_30_s_after_the_log_stops_once_past_90_s()
    {
        var start = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var now = start;
        // The log advances until 120 s, then stays silent.
        await Assert.ThrowsAsync<InvalidOperationException>(() => ManagedPostgres.WaitUntilAcceptingAsync(_ => Task.FromResult(1),
            ManagedPostgres.StartWait, TimeSpan.FromSeconds(1), CancellationToken.None,
            (step, _) => { now += step; return Task.CompletedTask; }, () => now,
            progress: () => (long)(Math.Min((now - start).TotalSeconds, 120) / 10)));
        Assert.Equal(TimeSpan.FromSeconds(150), now - start);
    }

    // Real PostgreSQL refusing connections for 120 s while its log advances (as during a long journal replay):
    // StartAsync must not give up at 90 s.
    [Theory]
    [InlineData("2026-12-22 12:10:30.200 -03 [1] LOG:  redo in progress, elapsed time: 30.10 s, current LSN: 0/9A000000", true)]
    [InlineData("2026-12-22 12:10:00.100 -03 [1] LOG:  checkpoint starting: end-of-recovery immediate wait", true)]
    [InlineData("2026-12-22 12:11:00.000 -03 [2] LOG:  waiting for WAL to become available at 0/1002000", false)]
    [InlineData("2026-12-22 12:12:06.204 -03 [3] FATAL:  the database system is not accepting connections", false)]
    [InlineData("2026-12-22 12:12:06.204 -03 [3] DETAIL:  Hot standby mode is disabled.", false)]
    [InlineData("2026-12-22 12:12:06.204 -03 [3] LOG:  connection received: host=127.0.0.1 port=50000", false)]
    public void Only_real_work_in_the_log_counts_as_progress(string line, bool progress) =>
        Assert.Equal(progress, ManagedPostgres.IsProgressLine(line));

    // Real PostgreSQL, real recovery past 90 s: a base backup replays ~30 archived WAL segments, each fetched in
    // ~4 s. The server refuses connections the whole time and writes "restored log file ... from archive" (LOG)
    // per segment; StartAsync must keep waiting while those lines appear and return once it accepts connections.
    [Fact]
    public async Task Real_postgres_still_recovering_after_90_s_is_not_given_up_while_its_log_advances()
    {
        var runtime = Environment.GetEnvironmentVariable("HOUSEMIX_TEST_POSTGRES_RUNTIME");
        if (!OperatingSystem.IsWindows() || string.IsNullOrWhiteSpace(runtime)) return;
        var profile = Directory.CreateTempSubdirectory("housemix-managed-postgres-long-");
        var postgres = new ManagedPostgres(runtime, profile.FullName, 55437);
        using var setup = postgres.AcquireSetupLock();
        var secret = Guid.NewGuid().ToString("N");
        await postgres.InitializeAsync(secret);
        var archive = Directory.CreateDirectory(Path.Combine(profile.FullName, "archive")).FullName;
        var backup = Path.Combine(profile.FullName, "base-backup");
        var archivePath = archive.Replace("\\", "\\\\");
        await postgres.StartAsync();
        try
        {
            await PsqlAsync(runtime, postgres, secret, $"ALTER SYSTEM SET archive_mode = on; ALTER SYSTEM SET archive_command = 'copy \"%p\" \"{archivePath}\\\\%f\"'");
            await postgres.StopAsync();
            await postgres.StartAsync();
            Assert.Equal(0, await RunToolWithPasswordAsync(runtime, secret, "pg_basebackup", "-h", "127.0.0.1", "-p", "55437", "-U", "postgres", "-w", "-D", backup, "-X", "fetch", "-c", "fast"));
            var load = string.Join("\n", ["CREATE TABLE replay_load (n int);",
                .. Enumerable.Range(0, 30).Select(_ => "INSERT INTO replay_load SELECT generate_series(1, 2000); SELECT pg_switch_wal();")]);
            await PsqlAsync(runtime, postgres, secret, load);
            for (var i = 0; i < 120 && Directory.GetFiles(archive).Length < 30; i++) await Task.Delay(500);
            Assert.True(Directory.GetFiles(archive).Length >= 30, "WAL segments were not archived");
        }
        finally { await postgres.StopAsync(); }
        Directory.Move(postgres.DataDirectory, postgres.DataDirectory + "-primary");
        Directory.Move(backup, postgres.DataDirectory);
        File.AppendAllText(Path.Combine(postgres.DataDirectory, "postgresql.conf"),
            "\nhot_standby = off\narchive_mode = off\n" +
            $"restore_command = 'ping -n 5 127.0.0.1 >NUL & copy \"{archivePath}\\\\%f\" \"%p\"'\n");
        File.WriteAllText(Path.Combine(postgres.DataDirectory, "recovery.signal"), "");
        try
        {
            var clock = Stopwatch.StartNew();
            var progressed = 0;
            await postgres.StartAsync(default, () => progressed++);
            Assert.InRange(clock.Elapsed.TotalSeconds, 95, 600);
            Assert.True(progressed > 0, "progress must be reported while the log advances");
            await AssertLoopbackAndClusterAsync(runtime, postgres, secret);
        }
        finally
        {
            await postgres.StopAsync();
        }
    }

    [Fact]
    public async Task Real_postgres_that_takes_40_s_to_accept_connections_is_waited_for()
    {
        var runtime = Environment.GetEnvironmentVariable("HOUSEMIX_TEST_POSTGRES_RUNTIME");
        if (!OperatingSystem.IsWindows() || string.IsNullOrWhiteSpace(runtime)) return;
        var profile = Directory.CreateTempSubdirectory("housemix-managed-postgres-slow-");
        var postgres = new ManagedPostgres(runtime, profile.FullName, 55435);
        using var setup = postgres.AcquireSetupLock();
        var secret = Guid.NewGuid().ToString("N");
        await postgres.InitializeAsync(secret);
        await postgres.StartAsync();
        await postgres.StopAsync();
        File.AppendAllText(Path.Combine(postgres.DataDirectory, "postgresql.conf"), "\nhot_standby = off\n");
        File.WriteAllText(Path.Combine(postgres.DataDirectory, "standby.signal"), "");
        try
        {
            var clock = Stopwatch.StartNew();
            var starting = postgres.StartAsync();
            await Task.Delay(TimeSpan.FromSeconds(40));
            Assert.False(starting.IsCompleted, "StartAsync returned before PostgreSQL accepted connections");
            Assert.Equal(0, await RunToolAsync(runtime, "pg_ctl", "-D", postgres.DataDirectory, "-w", "promote"));
            await starting.WaitAsync(TimeSpan.FromSeconds(30));
            Assert.InRange(clock.Elapsed.TotalSeconds, 40, 90);
            await AssertLoopbackAndClusterAsync(runtime, postgres, secret);
        }
        finally
        {
            await postgres.StopAsync();
        }
    }

    [Fact]
    public async Task Real_postgres_that_never_accepts_fails_after_90_s_and_is_left_running()
    {
        var runtime = Environment.GetEnvironmentVariable("HOUSEMIX_TEST_POSTGRES_RUNTIME");
        if (!OperatingSystem.IsWindows() || string.IsNullOrWhiteSpace(runtime)) return;
        var profile = Directory.CreateTempSubdirectory("housemix-managed-postgres-never-");
        var postgres = new ManagedPostgres(runtime, profile.FullName, 55436);
        using var setup = postgres.AcquireSetupLock();
        await postgres.InitializeAsync(Guid.NewGuid().ToString("N"));
        await postgres.StartAsync();
        await postgres.StopAsync();
        File.AppendAllText(Path.Combine(postgres.DataDirectory, "postgresql.conf"), "\nhot_standby = off\n");
        File.WriteAllText(Path.Combine(postgres.DataDirectory, "standby.signal"), "");
        try
        {
            var clock = Stopwatch.StartNew();
            await Assert.ThrowsAsync<InvalidOperationException>(() => postgres.StartAsync());
            Assert.InRange(clock.Elapsed.TotalSeconds, 89, 120);
            Assert.Equal(0, await RunToolAsync(runtime, "pg_ctl", "-D", postgres.DataDirectory, "status"));
        }
        finally
        {
            await RunToolAsync(runtime, "pg_ctl", "-D", postgres.DataDirectory, "-w", "promote");
            await postgres.StopAsync();
        }
    }

    private static async Task PsqlAsync(string runtime, ManagedPostgres postgres, string password, string sql)
    {
        var file = Path.GetTempFileName();
        try
        {
            File.WriteAllText(file, sql);
            Assert.Equal(0, await RunToolWithPasswordAsync(runtime, password, "psql", "-w", "-X", "-q", "-v", "ON_ERROR_STOP=1",
                "-h", "127.0.0.1", "-p", postgres.Port.ToString(), "-U", "postgres", "-f", file));
        }
        finally { File.Delete(file); }
    }

    private static Task<int> RunToolAsync(string runtime, string tool, params string[] arguments) =>
        RunToolWithPasswordAsync(runtime, null, tool, arguments);

    private static async Task<int> RunToolWithPasswordAsync(string runtime, string? password, string tool, params string[] arguments)
    {
        var info = new ProcessStartInfo(Path.Combine(runtime, "bin", tool + ".exe"))
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true,
        };
        foreach (var argument in arguments) info.ArgumentList.Add(argument);
        if (password is not null) info.Environment["PGPASSWORD"] = password;
        using var child = Process.Start(info)!;
        _ = child.StandardOutput.ReadToEndAsync();
        _ = child.StandardError.ReadToEndAsync();
        await child.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(60));
        return child.ExitCode;
    }

    private static async Task AssertLoopbackAndClusterAsync(string runtime, ManagedPostgres postgres, string password)
    {
        var info = new ProcessStartInfo(Path.Combine(runtime, "bin", "psql.exe"))
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true,
        };
        foreach (var argument in new[]
        {
            "-w", "-X", "-At", "-h", "127.0.0.1", "-p", postgres.Port.ToString(), "-U", "postgres",
            "-c", "SELECT current_setting('listen_addresses'), current_setting('data_directory')",
        }) info.ArgumentList.Add(argument);
        info.Environment["PGPASSWORD"] = password;
        using var child = Process.Start(info)!;
        var result = await child.StandardOutput.ReadToEndAsync();
        await child.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(15));
        Assert.Equal(0, child.ExitCode);
        var values = result.Trim().Split('|', 2);
        Assert.Equal("127.0.0.1", values[0]);
        Assert.Equal(postgres.DataDirectory, Path.GetFullPath(values[1]), ignoreCase: true);
    }
}
