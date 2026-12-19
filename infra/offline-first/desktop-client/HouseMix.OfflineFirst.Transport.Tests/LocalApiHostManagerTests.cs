using HouseMix.OfflineFirst.Transport;
using Xunit;

namespace HouseMix.OfflineFirst.Transport.Tests;

public sealed class LocalApiHostManagerTests
{
    [Fact]
    public async Task StartsWithDefaultTimeoutAndObservesRuntimeExit()
    {
        var executable = OperatingSystem.IsWindows() ? "node.exe" : "node";
        var node = (Environment.GetEnvironmentVariable("PATH") ?? "")
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Select(directory => Path.GetFullPath(Path.Combine(directory.Trim('"'), executable)))
            .FirstOrDefault(File.Exists);
        Assert.NotNull(node);

        var directory = Directory.CreateTempSubdirectory("housemix-host-test-");
        var script = Path.Combine(directory.FullName, "health.cjs");
        try
        {
            await File.WriteAllTextAsync(script, """
                const http = require("node:http");
                const server = http.createServer((request, response) => {
                  if (request.url === "/stop") {
                    response.end("stopping", () => server.close(() => process.exit(23)));
                    server.closeIdleConnections();
                    return;
                  }
                  response.setHeader("X-HouseMix-Local-Process", process.pid);
                  response.end("ready");
                });
                server.listen(Number(process.env.HOUSEMIX_API_PORT), "127.0.0.1");
                """);
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var options = new LocalApiHostOptions(node, script, directory.FullName,
                "postgres://synthetic:synthetic@127.0.0.1/housemix_test", Port: 8080);
            await using var manager = new LocalApiHostManager(options);
            await manager.StartAsync(timeout.Token);
            Assert.True(manager.IsRunning);

            using var client = new HttpClient(new HttpClientHandler { UseProxy = false });
            var exit = manager.WaitForExitAsync(timeout.Token);
            await client.GetStringAsync("http://127.0.0.1:8080/stop", timeout.Token);
            await exit;
            Assert.False(manager.IsRunning);
        }
        finally
        {
            File.Delete(script);
            directory.Delete();
        }
    }
}
