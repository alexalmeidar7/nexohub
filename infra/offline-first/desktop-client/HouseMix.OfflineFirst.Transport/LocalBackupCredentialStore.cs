using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text.Json;

namespace HouseMix.OfflineFirst.Transport;

public sealed record LocalBackupConfiguration(Guid TenantId, string PgDumpPath, string Key)
{
    public const long MaximumBytes = 4L * 1024 * 1024 * 1024;
    public override string ToString() => $"LocalBackupConfiguration({TenantId})";
}

[SupportedOSPlatform("windows")]
public sealed class LocalBackupCredentialStore(string? path = null)
{
    private static readonly byte[] Entropy = "HouseMix.OfflineFirst.LocalBackup.v1"u8.ToArray();
    private readonly string _path = path ?? Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "HouseMix", "OfflineFirst", "backup-credential.bin");

    public async Task CreateAsync(Guid tenantId, string pgDumpPath, CancellationToken cancellationToken = default)
    {
        if (tenantId == Guid.Empty || !Path.IsPathFullyQualified(pgDumpPath) || !File.Exists(pgDumpPath))
            throw new ArgumentException("Invalid local backup configuration.");
        var key = RandomNumberGenerator.GetBytes(32);
        var plaintext = JsonSerializer.SerializeToUtf8Bytes(new LocalBackupConfiguration(tenantId, pgDumpPath, Convert.ToHexString(key)));
        var temporary = _path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            var ciphertext = ProtectedData.Protect(plaintext, Entropy, DataProtectionScope.CurrentUser);
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            await using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, FileOptions.Asynchronous))
            {
                await stream.WriteAsync(ciphertext, cancellationToken);
                stream.Flush(flushToDisk: true);
            }
            File.Move(temporary, _path, overwrite: false);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintext);
            CryptographicOperations.ZeroMemory(key);
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    public async Task<LocalBackupConfiguration?> LoadAsync(CancellationToken cancellationToken = default)
    {
        if (!File.Exists(_path)) return null;
        if (new FileInfo(_path).Length > 16_384) throw new CryptographicException("Protected backup configuration exceeds its size limit.");
        var ciphertext = await File.ReadAllBytesAsync(_path, cancellationToken);
        var plaintext = ProtectedData.Unprotect(ciphertext, Entropy, DataProtectionScope.CurrentUser);
        try
        {
            var configuration = JsonSerializer.Deserialize<LocalBackupConfiguration>(plaintext);
            if (configuration is null || configuration.TenantId == Guid.Empty ||
                !Path.IsPathFullyQualified(configuration.PgDumpPath) || configuration.Key?.Length != 64 ||
                !configuration.Key.All(Uri.IsHexDigit))
                throw new CryptographicException("Invalid protected backup configuration.");
            return configuration;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintext);
        }
    }
}
