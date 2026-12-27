using System.Net;
using System.Security.Cryptography.X509Certificates;
using HouseMix.OfflineFirst.Transport;
using Xunit;

namespace HouseMix.OfflineFirst.Transport.Tests;

public sealed class StationLanIdentityTests
{
    [Fact]
    public async Task PreparationPersistsIdentityAndExportsOnlyThePublicCertificate()
    {
        if (!OperatingSystem.IsWindows()) return;
        var directory = Directory.CreateTempSubdirectory("housemix-lan-identity-");
        try
        {
            var identity = new StationLanIdentity(directory.FullName);
            await identity.PrepareAsync();
            var pem = await File.ReadAllTextAsync(identity.CertificatePath);
            using var certificate = X509Certificate2.CreateFromPem(pem);
            Assert.False(certificate.HasPrivateKey);
            Assert.Matches("^housemix-[a-f0-9]{32}\\.invalid$", certificate.GetNameInfo(X509NameType.DnsName, false));
            var protectedBytes = await File.ReadAllBytesAsync(Path.Combine(directory.FullName, "station-lan-identity.bin"));
            await identity.PrepareAsync();
            Assert.Equal(pem, await File.ReadAllTextAsync(identity.CertificatePath));
            Assert.Equal(protectedBytes, await File.ReadAllBytesAsync(Path.Combine(directory.FullName, "station-lan-identity.bin")));
            // The local server must be able to present it: certificate and private key as a matching PEM pair.
            var material = await identity.ExportAsync();
            Assert.NotNull(material);
            Assert.Equal(pem, material.Value.Certificate);
            using var served = X509Certificate2.CreateFromPem(material.Value.Certificate, material.Value.PrivateKey);
            Assert.True(served.HasPrivateKey);
            Assert.Contains(certificate.Extensions.OfType<X509BasicConstraintsExtension>(), extension => extension.CertificateAuthority);
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }

    [Theory]
    [InlineData("10.88.18.226", 27, "10.88.18.224/27")]
    [InlineData("172.16.55.133", 24, "172.16.55.0/24")]
    [InlineData("192.168.11.23", 16, "192.168.0.0/16")]
    [InlineData("127.0.0.2", 24, null)]
    [InlineData("169.254.1.2", 24, null)]
    [InlineData("172.32.55.133", 24, null)]
    [InlineData("192.168.11.0", 24, null)]
    [InlineData("10.88.18.226", 8, null)]
    public void RestrictsLanToTheConnectedPrivateSubnet(string address, int prefix, string? cidr)
    {
        if (!OperatingSystem.IsWindows()) return;
        var network = StationLanIdentity.PrivateNetwork(IPAddress.Parse(address), prefix);
        Assert.Equal(cidr, network?.Cidr);
    }

    [Fact]
    public void ChoosesTheStationNetworkWhenThereIsASecondCard()
    {
#pragma warning disable CA1416
        var station = new StationNetwork("192.168.1.10", "192.168.1.0/24", true, true);
        var cameras = new StationNetwork("10.0.0.5", "10.0.0.0/24", false, true);
        var wifi = new StationNetwork("192.168.0.7", "192.168.0.0/24", true, false);
        Assert.Equal("192.168.1.10", StationLanIdentity.ChooseNetwork([cameras, station])?.Address);
        Assert.Equal("192.168.1.10", StationLanIdentity.ChooseNetwork([wifi, station])?.Address);
        Assert.Equal("10.0.0.5", StationLanIdentity.ChooseNetwork([cameras])?.Address);
        Assert.Null(StationLanIdentity.ChooseNetwork([]));
        Assert.Null(StationLanIdentity.ChooseNetwork([cameras, cameras with { Address = "10.1.0.5" }]));
#pragma warning restore CA1416
    }
}
