using System.Runtime.Versioning;
using HouseMix.OfflineFirst.Transport;
using Xunit;

namespace HouseMix.OfflineFirst.Transport.Tests;

[SupportedOSPlatform("windows")]
public sealed class LocalBackupCredentialStoreTests
{
    [Fact]
    public async Task FreshStationGetsProtectedBackupSettingsAndASecondWriteCannotReplaceThem()
    {
        if (!OperatingSystem.IsWindows()) return;
        var root = Directory.CreateTempSubdirectory("housemix-backup-settings-");
        var dump = Path.Combine(root.FullName, "pg_dump.exe");
        var credential = Path.Combine(root.FullName, "backup-credential.bin");
        await File.WriteAllBytesAsync(dump, []);
        try
        {
            var store = new LocalBackupCredentialStore(credential);
            Assert.Null(await store.LoadAsync());
            var station = Guid.NewGuid();
            await store.CreateAsync(station, dump);
            var configuration = await store.LoadAsync();
            Assert.NotNull(configuration);
            Assert.Equal(station, configuration.TenantId);
            Assert.Equal(dump, configuration.PgDumpPath);
            Assert.Matches("^[0-9A-F]{64}$", configuration.Key);
            Assert.DoesNotContain(configuration.Key, System.Text.Encoding.UTF8.GetString(await File.ReadAllBytesAsync(credential)));
            await Assert.ThrowsAsync<IOException>(() => store.CreateAsync(Guid.NewGuid(), dump));
            Assert.Equal(configuration, await store.LoadAsync());
        }
        finally
        {
            File.Delete(credential);
            File.Delete(dump);
            root.Delete();
        }
    }
}
