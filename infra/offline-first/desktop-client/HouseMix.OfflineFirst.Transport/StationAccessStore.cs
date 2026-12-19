using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text.Json;

namespace HouseMix.OfflineFirst.Transport;

[SupportedOSPlatform("windows")]
public static class StationAccessStore
{
    private static readonly byte[] Entropy = "HouseMix.StationAccess.v1"u8.ToArray();
    private static string Location => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "HouseMix", "OfflineFirst", "access-binding.bin");
    public sealed record Binding(string Vault, string Password, Guid Tenant);

    public static void Bind(Binding entry)
    {
        if (!Path.IsPathFullyQualified(entry.Vault) || entry.Vault.StartsWith(@"\\") ||
            entry.Tenant == Guid.Empty || entry.Password.Length is <16 or >512)
            throw new InvalidDataException();
        var file = new FileInfo(entry.Vault);
        if (!file.Exists || file.Length is <45 or >16384 || file.Attributes.HasFlag(FileAttributes.ReparsePoint))
            throw new InvalidDataException();
        var bytes = JsonSerializer.SerializeToUtf8Bytes(entry);
        try
        {
            var sealedBytes = ProtectedData.Protect(bytes,Entropy,DataProtectionScope.CurrentUser);
            Directory.CreateDirectory(Path.GetDirectoryName(Location)!);
            var temporary = Location + "." + Guid.NewGuid().ToString("N") + ".tmp";
            using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                output.Write(sealedBytes);
                output.Flush(true);
            }
            File.Move(temporary, Location, false);
        }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }

    public static Binding? Read()
    {
        if (!File.Exists(Location)) return null;
        var buffer = ProtectedData.Unprotect(File.ReadAllBytes(Location),Entropy,DataProtectionScope.CurrentUser);
        try { return JsonSerializer.Deserialize<Binding>(buffer) ?? throw new InvalidDataException(); }
        finally { CryptographicOperations.ZeroMemory(buffer); }
    }
}
