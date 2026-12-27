using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace HouseMix.OfflineFirst.Transport;

public sealed record StationLanBinding(string Address, string Cidr, string Certificate, string PrivateKey)
{
    public override string ToString() => $"Station LAN {Address} ({Cidr})";
}

public sealed record StationNetwork(string Address, string Cidr, bool Gateway, bool Wired);

[SupportedOSPlatform("windows")]
public sealed class StationLanIdentity(string directory)
{
    private static readonly byte[] Entropy = "HouseMix.OfflineFirst.StationLanIdentity.v1"u8.ToArray();
    public const int Port = 8787;

    private string ProtectedPath => Path.Combine(directory, "station-lan-identity.bin");
    public string CertificatePath => Path.Combine(directory, "station-lan-certificate.pem");
    private bool IsPrepared => File.Exists(ProtectedPath);

    public static StationLanIdentity ForCurrentUser() => new(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HouseMix", "OfflineFirst"));

    public async Task PrepareAsync()
    {
        using var existing = await LoadAsync().ConfigureAwait(false);
        // The Desktop refuses a self-signed certificate that is not marked as its own authority: identities
        // made before that mark never linked a computer and are replaced.
        if (existing is not null && existing.Extensions.OfType<X509BasicConstraintsExtension>().Any(extension => extension.CertificateAuthority))
        {
            await PublishAsync(CertificatePath, System.Text.Encoding.ASCII.GetBytes(existing.ExportCertificatePem()), true).ConfigureAwait(false);
            return;
        }

        var hostname = $"housemix-{Guid.NewGuid():N}.invalid";
        using var rsa = RSA.Create(2048);
        var request = new CertificateRequest($"CN={hostname}", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var sans = new SubjectAlternativeNameBuilder();
        sans.AddDnsName(hostname);
        request.CertificateExtensions.Add(sans.Build());
        request.CertificateExtensions.Add(new X509KeyUsageExtension(
            X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment | X509KeyUsageFlags.KeyCertSign, true));
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(true, true, 0, true));
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(new OidCollection { new Oid("1.3.6.1.5.5.7.3.1") }, true));
        var today = DateTimeOffset.UtcNow;
        using var certificate = request.CreateSelfSigned(today.AddMinutes(-5), today.AddYears(5));
        var clear = certificate.Export(X509ContentType.Pfx);
        try
        {
            await PublishAsync(ProtectedPath, ProtectedData.Protect(clear, Entropy, DataProtectionScope.CurrentUser), true).ConfigureAwait(false);
            await PublishAsync(CertificatePath, System.Text.Encoding.ASCII.GetBytes(certificate.ExportCertificatePem()), true).ConfigureAwait(false);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(clear);
        }
    }

    public async Task<StationLanBinding?> BindAsync(string nodePath, int port)
    {
        var network = ResolveNetwork(nodePath, port);
        if (network is null) return null;
        var material = await ExportAsync().ConfigureAwait(false);
        return material is null ? null : new StationLanBinding(network.Value.Address, network.Value.Cidr,
            material.Value.Certificate, material.Value.PrivateKey);
    }

    /// <summary>The certificate and key the local server presents to the secondaries, as PEM.</summary>
    public async Task<(string Certificate, string PrivateKey)?> ExportAsync()
    {
        using var certificate = await LoadAsync().ConfigureAwait(false);
        if (certificate is null || DateTime.UtcNow >= certificate.NotAfter.ToUniversalTime() ||
            DateTime.UtcNow < certificate.NotBefore.ToUniversalTime()) return null;
        using var key = certificate.GetRSAPrivateKey();
        if (key is null) throw new CryptographicException("Station certificate has no private key.");
        return (certificate.ExportCertificatePem(), PrivateKeyPem(key));
    }

    // Windows loads a PFX key as exportable only in encrypted form: the plain export is refused
    // ("operation not supported"). The key goes out encrypted with a throwaway password and comes back in memory.
    private static string PrivateKeyPem(RSA key)
    {
        try
        {
            return key.ExportPkcs8PrivateKeyPem();
        }
        catch (CryptographicException)
        {
            var password = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
            var encrypted = key.ExportEncryptedPkcs8PrivateKey(password,
                new PbeParameters(PbeEncryptionAlgorithm.Aes256Cbc, HashAlgorithmName.SHA256, 2048));
            using var plain = RSA.Create();
            plain.ImportEncryptedPkcs8PrivateKey(password, encrypted, out _);
            return plain.ExportPkcs8PrivateKeyPem();
        }
    }

    private (string Address, string Cidr)? ResolveNetwork(string nodePath, int port) =>
        port == Port && IsPrepared && StationLanFirewall.IsConfigured(nodePath, port) ? SelectNetwork() : null;

    public static (string Address, string Cidr)? SelectNetwork()
    {
        // A vMix computer often has a second card (NDI, cameras): the station network is the one with a gateway,
        // wired before Wi-Fi. Without a gateway anywhere, a single private network still works.
        var candidates = NetworkInterface.GetAllNetworkInterfaces()
            .Where(adapter => adapter.OperationalStatus == OperationalStatus.Up &&
                adapter.NetworkInterfaceType is NetworkInterfaceType.Ethernet or NetworkInterfaceType.Wireless80211)
            .SelectMany(adapter =>
            {
                var properties = adapter.GetIPProperties();
                var gateway = properties.GatewayAddresses.Any(entry =>
                    entry.Address.AddressFamily == AddressFamily.InterNetwork && !entry.Address.Equals(IPAddress.Any));
                return properties.UnicastAddresses
                    .Select(unicast => PrivateNetwork(unicast.Address, unicast.PrefixLength))
                    .Where(network => network.HasValue)
                    .Select(network => new StationNetwork(network!.Value.Address, network.Value.Cidr, gateway,
                        adapter.NetworkInterfaceType == NetworkInterfaceType.Ethernet));
            })
            .ToArray();
        return ChooseNetwork(candidates);
    }

    public static (string Address, string Cidr)? ChooseNetwork(IReadOnlyCollection<StationNetwork> candidates)
    {
        var distinct = candidates.Distinct().ToArray();
        var routed = distinct.Where(network => network.Gateway).ToArray();
        if (routed.Length == 0) return distinct.Length == 1 ? (distinct[0].Address, distinct[0].Cidr) : null;
        // A fixed order keeps the same address at every check, so the server does not restart by itself.
        var chosen = routed.OrderByDescending(network => network.Wired)
            .ThenBy(network => network.Address, StringComparer.Ordinal).First();
        return (chosen.Address, chosen.Cidr);
    }

    public static (string Address, string Cidr)? PrivateNetwork(IPAddress address, int prefix)
    {
        if (address.AddressFamily != AddressFamily.InterNetwork || prefix is < 16 or > 30) return null;
        var bytes = address.GetAddressBytes();
        if (!(bytes[0] == 10 || bytes[0] == 172 && bytes[1] is >= 16 and <= 31 ||
            bytes[0] == 192 && bytes[1] == 168)) return null;
        var number = System.Buffers.Binary.BinaryPrimitives.ReadUInt32BigEndian(bytes);
        var mask = uint.MaxValue << (32 - prefix);
        var network = number & mask;
        if (number == network || number == (network | ~mask)) return null;
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(bytes, network);
        return (address.ToString(), $"{new IPAddress(bytes)}/{prefix}");
    }

    private async Task<X509Certificate2?> LoadAsync()
    {
        if (!File.Exists(ProtectedPath)) return null;
        if (new FileInfo(ProtectedPath).Length > 16_384) throw new IOException("Station identity exceeds its format limit.");
        var encrypted = await File.ReadAllBytesAsync(ProtectedPath).ConfigureAwait(false);
        var clear = ProtectedData.Unprotect(encrypted, Entropy, DataProtectionScope.CurrentUser);
        try
        {
            return new X509Certificate2(clear, (string?)null, X509KeyStorageFlags.EphemeralKeySet | X509KeyStorageFlags.Exportable);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(clear);
        }
    }

    private async Task PublishAsync(string path, byte[] bytes, bool overwrite)
    {
        Directory.CreateDirectory(directory);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await File.WriteAllBytesAsync(temporary, bytes).ConfigureAwait(false);
            File.Move(temporary, path, overwrite);
        }
        finally
        {
            File.Delete(temporary);
        }
    }
}

[SupportedOSPlatform("windows")]
internal static class StationLanFirewall
{
    public static bool IsConfigured(string nodePath, int port)
    {
        try
        {
            var type = Type.GetTypeFromProgID("HNetCfg.FwPolicy2");
            if (type is null) return false;
            dynamic policy = Activator.CreateInstance(type)!;
            // The station's own networks: a Windows domain (1) and a private network (2). Never a public one.
            var trusted = new[] { 1, 2 }.Where(profile => ((int)policy.CurrentProfileTypes & profile) != 0).ToArray();
            // A station that already runs without the Windows firewall on them has no rule to check.
            if (trusted.Any(profile => !(bool)policy.FirewallEnabled[profile])) return true;
            trusted = trusted.Where(profile => !(bool)policy.BlockAllInboundTraffic[profile] &&
                (int)policy.DefaultInboundAction[profile] == 0).ToArray();
            if (trusted.Length == 0) return false;
            var expectedPort = port.ToString(System.Globalization.CultureInfo.InvariantCulture);
            bool Matches(dynamic rule, int protocol, string localAddresses) =>
                rule.Enabled && rule.Direction == 1 && ((int)rule.Profiles & 4) == 0 &&
                trusted.Any(profile => ((int)rule.Profiles & profile) != 0) && rule.Action == 1 &&
                rule.Protocol == protocol && rule.LocalPorts == expectedPort && !rule.EdgeTraversal &&
                string.Equals(rule.ApplicationName, nodePath, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(rule.RemoteAddresses, "LocalSubnet", StringComparison.OrdinalIgnoreCase) &&
                ((string)rule.LocalAddresses).Split(',').ToHashSet(StringComparer.OrdinalIgnoreCase)
                    .SetEquals(localAddresses.Split(','));
            // The system may canonicalize IPv4 CIDRs to dotted-decimal masks.
            dynamic https = policy.Rules.Item("House Mix Desktop Station HTTPS v1");
            dynamic discovery = policy.Rules.Item("House Mix Desktop Station Discovery v1");
            return (Matches(https, 6, "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16") ||
                Matches(https, 6, "10.0.0.0/255.0.0.0,172.16.0.0/255.240.0.0,192.168.0.0/255.255.0.0")) &&
                (Matches(discovery, 17, "239.255.77.88") || Matches(discovery, 17, "239.255.77.88/255.255.255.255"));
        }
        catch (Exception exception) when (exception is COMException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException)
        {
            return false;
        }
    }
}
