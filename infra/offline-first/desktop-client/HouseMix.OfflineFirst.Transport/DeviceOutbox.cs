using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace HouseMix.OfflineFirst.Transport;

/// <summary>Durable workstation queue for the local API. Cloud and business writes are outside this transport.</summary>
[SupportedOSPlatform("windows")]
public sealed class DeviceOutbox(HttpClient http, DeviceCredentialStore credentials, string directory)
{
    private static readonly byte[] Entropy = "HouseMix.OfflineFirst.Outbox.v1"u8.ToArray();

    public async Task EnqueueAsync(OutboxMutation mutation, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(mutation);
        ArgumentException.ThrowIfNullOrWhiteSpace(mutation.AggregateType);
        ArgumentException.ThrowIfNullOrWhiteSpace(mutation.AggregateId);
        if (mutation.AggregateType.Length > 80 || mutation.AggregateId.Length > 160 ||
            mutation.IdempotencyKey is null || mutation.IdempotencyKey.Length is < 8 or > 160 ||
            mutation.Payload.ValueKind != JsonValueKind.Object ||
            JsonSerializer.SerializeToUtf8Bytes(mutation).Length > 60 * 1024)
            throw new ArgumentException("Invalid local outbox mutation.", nameof(mutation));

        var saved = await LoadEnrollmentAsync(cancellationToken);
        var path = QueuePath(saved);
        using var fileLock = Lock(path);
        if (File.Exists(path) && new FileInfo(path).Length > 8 * 1024 * 1024)
            throw new IOException("The local outbox has reached its storage limit.");
        var queue = Read(path);
        var prior = queue.FirstOrDefault(entry => entry.Mutation.IdempotencyKey == mutation.IdempotencyKey);
        if (prior is not null)
        {
            if (prior.Mutation.AggregateType != mutation.AggregateType ||
                prior.Mutation.AggregateId != mutation.AggregateId ||
                prior.Mutation.Payload.GetRawText() != mutation.Payload.GetRawText())
                throw new InvalidOperationException("An outbox key already belongs to a different mutation.");
            return;
        }
        queue.Add(new QueueEntry(mutation, null));
        Write(path, queue);
    }

    public async Task<int> FlushAsync(CancellationToken cancellationToken = default)
    {
        var saved = await LoadEnrollmentAsync(cancellationToken);
        var path = QueuePath(saved);
        using var fileLock = Lock(path);
        var queue = Read(path);
        if (queue.All(entry => entry.AcknowledgedAt is not null)) return 0;

        var identity = await new DeviceIdentityClient(http, credentials).GetCurrentAsync(cancellationToken);
        if (identity.DeviceId != saved.DeviceId || identity.TenantSlug != saved.TenantSlug)
            throw new DeviceIdentityMismatchException("The enrollment changed while opening the outbox.");

        var count = 0;
        for (var index = 0; index < queue.Count && count < 50; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var entry = queue[index];
            if (entry.AcknowledgedAt is not null) continue;
            using var request = new HttpRequestMessage(HttpMethod.Post, "/v1/sync/outbox");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", saved.DeviceKey);
            request.Content = JsonContent.Create(entry.Mutation);
            using var response = await http.SendAsync(request, cancellationToken);
            response.EnsureSuccessStatusCode();
            var receipt = await response.Content.ReadFromJsonAsync<Receipt>(cancellationToken: cancellationToken);
            if (receipt is not { Accepted: true, Event.Id: var id } || !Guid.TryParse(id, out _))
                throw new InvalidDataException("The local API did not acknowledge the outbox event.");
            queue[index] = entry with { AcknowledgedAt = DateTimeOffset.UtcNow };
            Write(path, queue);
            count++;
        }
        return count;
    }

    private async Task<DeviceEnrollmentState> LoadEnrollmentAsync(CancellationToken cancellationToken)
    {
        var saved = await credentials.LoadAsync(cancellationToken);
        if (saved is not { Status: "enrolled" } || !Guid.TryParse(saved.DeviceId, out _) ||
            string.IsNullOrWhiteSpace(saved.TenantSlug) || string.IsNullOrWhiteSpace(saved.DeviceKey))
            throw new InvalidOperationException("The workstation needs a local device enrollment.");
        return saved;
    }

    private string QueuePath(DeviceEnrollmentState saved)
    {
        Directory.CreateDirectory(directory);
        return Path.Combine(directory, Guid.Parse(saved.DeviceId!).ToString("N") + ".queue");
    }

    private static FileStream Lock(string path) =>
        new(path + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);

    private static List<QueueEntry> Read(string path)
    {
        if (!File.Exists(path)) return [];
        var clear = ProtectedData.Unprotect(File.ReadAllBytes(path), Entropy, DataProtectionScope.CurrentUser);
        try { return JsonSerializer.Deserialize<List<QueueEntry>>(clear) ?? throw new InvalidDataException("Invalid outbox."); }
        finally { CryptographicOperations.ZeroMemory(clear); }
    }

    private static void Write(string path, List<QueueEntry> queue)
    {
        var clear = JsonSerializer.SerializeToUtf8Bytes(queue);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            var encrypted = ProtectedData.Protect(clear, Entropy, DataProtectionScope.CurrentUser);
            using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                stream.Write(encrypted);
                stream.Flush(flushToDisk: true);
            }
            File.Move(temporary, path, overwrite: true);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(clear);
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private sealed record QueueEntry(OutboxMutation Mutation, DateTimeOffset? AcknowledgedAt);
    private sealed record Receipt(bool Accepted, ReceiptEvent? Event);
    private sealed record ReceiptEvent(string Id);
}

public sealed record OutboxMutation(
    [property: JsonPropertyName("aggregate_type")] string AggregateType,
    [property: JsonPropertyName("aggregate_id")] string AggregateId,
    [property: JsonPropertyName("payload")] JsonElement Payload,
    [property: JsonPropertyName("idempotency_key")] string IdempotencyKey)
{
    [JsonPropertyName("operation")]
    public string Operation => "upsert";
}
