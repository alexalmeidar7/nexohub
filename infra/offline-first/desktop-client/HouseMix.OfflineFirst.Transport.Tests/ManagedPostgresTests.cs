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
