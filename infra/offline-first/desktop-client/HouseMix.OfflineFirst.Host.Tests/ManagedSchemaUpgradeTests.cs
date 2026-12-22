using HouseMix.OfflineFirst.Host;
using Xunit;

namespace HouseMix.OfflineFirst.Host.Tests;

public sealed class ManagedSchemaUpgradeTests
{
    private const string Records = "housemix_commercial_records";

    [Theory]
    [InlineData(0)]
    [InlineData(1, "housemix_commercial_records_domain_check")]
    [InlineData(11, "housemix_commercial_records_domain_v11_check")]
    // 033 to 035 (applied by the local API) go past the old fixed list: v12, v13, v14.
    [InlineData(12, "housemix_commercial_records_domain_v12_check")]
    [InlineData(14, "housemix_commercial_records_domain_v14_check")]
    [InlineData(23, "housemix_commercial_records_domain_v23_check")]
    [InlineData(14, "housemix_commercial_records_domain_v9_check", "housemix_commercial_records_domain_v14_check")]
    [InlineData(0, "housemix_commercial_records_domain_v12x_check", "housemix_commercial_records_domain_v_check",
        "housemix_commercial_imports_domain_v12_check", "housemix_commercial_records_domain_v1_check")]
    public void Reads_the_newest_numbered_domain_check(int expected, params string[] names) =>
        Assert.Equal(expected, ManagedSchemaUpgrade.DomainLevel(names, Records));

    [Fact]
    public void The_union_check_from_036_on_is_newer_than_any_number() =>
        Assert.Equal(ManagedSchemaUpgrade.Extended, ManagedSchemaUpgrade.DomainLevel(
            new[] { "housemix_commercial_records_domain_ext_check", "housemix_commercial_records_domain_v11_check" }, Records));

    // Real PostgreSQL: set HOUSEMIX_TEST_HOST_DATABASE_URL to a disposable database (never a station's)
    // named housemix_local, user housemix_runtime, on 127.0.0.1. The scenario harness snapshots the data
    // before and after each start and runs this once per start.
    [Fact]
    public async Task Starts_on_the_given_disposable_database()
    {
        var url = Environment.GetEnvironmentVariable("HOUSEMIX_TEST_HOST_DATABASE_URL");
        if (string.IsNullOrWhiteSpace(url)) return;
        await ManagedSchemaUpgrade.ApplyAsync(url, CancellationToken.None);
    }
}
