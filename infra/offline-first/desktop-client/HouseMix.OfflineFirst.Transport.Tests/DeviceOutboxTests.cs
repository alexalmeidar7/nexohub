using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using HouseMix.OfflineFirst.Transport;
using Xunit;

namespace HouseMix.OfflineFirst.Transport.Tests;

public sealed class DeviceOutboxTests
{
    [Fact]
    public async Task RestartAndLostResponseReplayTheSameKeyThenRetainTheReceipt()
    {
        if (!OperatingSystem.IsWindows()) return;
        var directory = Path.Combine(Path.GetTempPath(), "nexo-outbox-" + Guid.NewGuid().ToString("N"));
        try
        {
            var id = Guid.NewGuid().ToString();
            var credentials = new DeviceCredentialStore(Path.Combine(directory, "credentials.bin"));
            await credentials.SaveAsync(new("enrolled", new string('K', 43), null, id, "station", "workstation", "Test"));
            var handler = new LocalApi(id);
            using var http = new HttpClient(handler) { BaseAddress = new Uri("https://local.invalid") };
            using var document = JsonDocument.Parse("""{"name":"Programa"}""");
            var mutation = new OutboxMutation("program", "one", document.RootElement, "unique-test-key");
            await new DeviceOutbox(http, credentials, directory).EnqueueAsync(mutation);
            var lostResponse = new DeviceOutbox(http, credentials, directory).FlushAsync();
            await Assert.ThrowsAsync<HttpRequestException>(() => lostResponse);
            var restarted = new DeviceOutbox(http, credentials, directory);
            await restarted.EnqueueAsync(mutation);
            Assert.Equal(1, await restarted.FlushAsync());
            Assert.Equal(0, await new DeviceOutbox(http, credentials, directory).FlushAsync());
            Assert.Equal(new[] { mutation.IdempotencyKey, mutation.IdempotencyKey }, handler.Keys);
        }
        finally
        {
            if (Directory.Exists(directory)) Directory.Delete(directory, recursive: true);
        }
    }

    private sealed class LocalApi(string deviceId) : HttpMessageHandler
    {
        public List<string> Keys { get; } = [];
        private readonly Guid _eventId = Guid.NewGuid();

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            if (request.Method == HttpMethod.Get)
                return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { device = new { id = deviceId, tenant_slug = "station", device_role = "workstation", label = "Test" } }) };
            var mutation = await request.Content!.ReadFromJsonAsync<OutboxMutation>(cancellationToken: token);
            Keys.Add(mutation!.IdempotencyKey);
            if (Keys.Count == 1) throw new HttpRequestException("Simulated lost response.");
            return new(HttpStatusCode.OK) { Content = JsonContent.Create(new { accepted = true, @event = new { id = _eventId } }) };
        }
    }
}
