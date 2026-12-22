using Npgsql;

namespace HouseMix.OfflineFirst.Host;

internal static class ManagedSchemaUpgrade
{
    public static async Task ApplyAsync(string url, CancellationToken cancellationToken)
    {
        var address = new Uri(url);
        if (address.Host != "127.0.0.1" || address.AbsolutePath != "/housemix_local" ||
            !address.UserInfo.StartsWith("housemix_runtime:", StringComparison.Ordinal))
            throw new InvalidOperationException("Unexpected managed database identity.");

        var settings = new NpgsqlConnectionStringBuilder
        {
            Host = address.Host,
            Port = address.Port,
            Database = "housemix_local",
            Username = "housemix_runtime",
            Password = Uri.UnescapeDataString(address.UserInfo["housemix_runtime:".Length..]),
            SslMode = SslMode.Disable,
            Timeout = 5,
            CommandTimeout = 10,
            Pooling = false
        };
        await using var connection = new NpgsqlConnection(settings.ConnectionString);
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using (var protect = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(13249780); SET LOCAL search_path = public, pg_catalog", connection, transaction))
            await protect.ExecuteNonQueryAsync(cancellationToken);

        await ApplyAdditiveMigrationAsync(connection, transaction, "012_local_scripts.sql", cancellationToken,
            "housemix_local_scripts", "housemix_local_script_revisions", "housemix_local_script_checkpoints",
            "housemix_local_script_sources");
        await ApplyAdditiveMigrationAsync(connection, transaction, "013_local_commercial.sql", cancellationToken,
            "housemix_commercial_records", "housemix_commercial_revisions", "housemix_commercial_sources",
            "housemix_commercial_imports", "housemix_commercial_checkpoints");
        await ApplyAdditiveMigrationAsync(connection, transaction, "014_local_interactivity.sql", cancellationToken,
            "housemix_interaction_activities", "housemix_interaction_changes", "housemix_interaction_votes",
            "housemix_interaction_chat");
        await ApplyAdditiveMigrationAsync(connection, transaction, "017_local_listener_votes.sql", cancellationToken,
            "housemix_listener_credentials", "housemix_listener_votes");
        // The commercial domain check is replaced by every migration that adds domains: 018 to 028
        // rename it v2..v11, the local API's 033 to 035 go on to v12..v14 (imports one number behind)
        // and 036 on merge everything into *_domain_ext_check. A database is judged by the newest
        // check it holds, never by a fixed list, and an older migration is never applied over a newer one.
        var records = await DomainLevelAsync(connection, transaction, "housemix_commercial_records", cancellationToken);
        var imports = await DomainLevelAsync(connection, transaction, "housemix_commercial_imports", cancellationToken);
        var media = await HasConstraintAsync(connection, transaction, "housemix_station_media", "housemix_station_media_mime_v2_check", cancellationToken);
        if (records == 1 && imports == 1 && !media)
        {
            await ApplyMigrationResourceAsync(connection, transaction, "018_local_ad_campaigns.sql", cancellationToken);
            records = await DomainLevelAsync(connection, transaction, "housemix_commercial_records", cancellationToken);
            imports = await DomainLevelAsync(connection, transaction, "housemix_commercial_imports", cancellationToken);
            media = await HasConstraintAsync(connection, transaction, "housemix_station_media", "housemix_station_media_mime_v2_check", cancellationToken);
        }
        if (records < 2 || imports < 2 || !media)
            throw new InvalidOperationException(
                $"Incomplete local campaigns migration (records check {Describe(records)}, imports check {Describe(imports)}, media check {(media ? "v2" : "missing")}).");
        await ApplyAdditiveMigrationAsync(connection, transaction, "019_local_ads_reporting.sql", cancellationToken,
            "housemix_ads_report_sources", "housemix_ads_report_events");
        await UpgradeDomainAsync(connection, transaction, "020_local_presenter_catalog.sql", 4, cancellationToken);
        await UpgradeDomainAsync(connection, transaction, "021_local_operations_catalog.sql", 5, cancellationToken);
        await UpgradeDomainAsync(connection, transaction, "022_local_blitz_history.sql", 6, cancellationToken);
        await ApplyAdditiveMigrationAsync(connection, transaction, "023_local_google_calendar.sql", cancellationToken,
            "housemix_google_calendar_links");
        await UpgradeDomainAsync(connection, transaction, "024_local_promo_screen.sql", 7, cancellationToken);
        await UpgradeDomainAsync(connection, transaction, "025_local_studio_catalog.sql", 8, cancellationToken);
        await UpgradeDomainAsync(connection, transaction, "026_local_studio_images.sql", 9, cancellationToken);
        await UpgradeDomainAsync(connection, transaction, "027_local_teleprompters.sql", 10, cancellationToken);
        await UpgradeDomainAsync(connection, transaction, "028_local_interaction_history.sql", 11, cancellationToken);
        await using var activitiesSchedule = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_interaction_activities'::regclass " +
            "AND conname='housemix_interaction_schedule_valid')", connection, transaction);
        if (!Equals(await activitiesSchedule.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "029_local_interaction_schedule.sql", cancellationToken);
        await using var activityMedia = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_interaction_activities'::regclass " +
            "AND conname='housemix_interaction_media_valid')", connection, transaction);
        if (!Equals(await activityMedia.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "030_local_interaction_media.sql", cancellationToken);
        await using var listenerChanges = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_interaction_changes'::regclass " +
            "AND conname='housemix_interaction_changes_listener_vote')", connection, transaction);
        if (!Equals(await listenerChanges.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "031_listener_vote_changes.sql", cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>Records-check level 0 (none), 1 (013's original), N (vN), or Extended (036 on).</summary>
    internal const int Extended = int.MaxValue;

    internal static int DomainLevel(IEnumerable<string> constraintNames, string table)
    {
        var level = 0;
        var prefix = table + "_domain_v";
        foreach (var name in constraintNames)
        {
            if (name == table + "_domain_ext_check") return Extended;
            if (name == table + "_domain_check") level = Math.Max(level, 1);
            else if (name.StartsWith(prefix, StringComparison.Ordinal) && name.EndsWith("_check", StringComparison.Ordinal) &&
                     int.TryParse(name.AsSpan(prefix.Length, name.Length - prefix.Length - "_check".Length),
                         System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var version) &&
                     version >= 2)
                level = Math.Max(level, version);
        }
        return level;
    }

    private static string Describe(int level) => level switch
    {
        Extended => "ext",
        0 => "missing",
        1 => "original",
        _ => "v" + level.ToString(System.Globalization.CultureInfo.InvariantCulture)
    };

    private static async Task<int> DomainLevelAsync(NpgsqlConnection connection, NpgsqlTransaction transaction,
        string table, CancellationToken cancellationToken)
    {
        await using var read = new NpgsqlCommand(
            "SELECT conname::text FROM pg_constraint WHERE contype='c' AND conrelid=to_regclass(@table)", connection, transaction);
        read.Parameters.AddWithValue("table", "public." + table);
        var names = new List<string>();
        await using (var reader = await read.ExecuteReaderAsync(cancellationToken))
            while (await reader.ReadAsync(cancellationToken)) names.Add(reader.GetString(0));
        return DomainLevel(names, table);
    }

    private static async Task<bool> HasConstraintAsync(NpgsqlConnection connection, NpgsqlTransaction transaction,
        string table, string constraint, CancellationToken cancellationToken)
    {
        await using var read = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass(@table) AND conname=@name)", connection, transaction);
        read.Parameters.AddWithValue("table", "public." + table);
        read.Parameters.AddWithValue("name", constraint);
        return Equals(await read.ExecuteScalarAsync(cancellationToken), true);
    }

    // Applies a numbered domain migration only to the exact version it was written for.
    private static async Task UpgradeDomainAsync(NpgsqlConnection connection, NpgsqlTransaction transaction,
        string migration, int target, CancellationToken cancellationToken)
    {
        var level = await DomainLevelAsync(connection, transaction, "housemix_commercial_records", cancellationToken);
        if (level >= target) return;
        if (level != target - 1)
            throw new InvalidOperationException(
                $"Unexpected commercial domain check before {migration} (found {Describe(level)}, expected v{target - 1}).");
        await ApplyMigrationResourceAsync(connection, transaction, migration, cancellationToken);
        level = await DomainLevelAsync(connection, transaction, "housemix_commercial_records", cancellationToken);
        if (level != target)
            throw new InvalidOperationException($"Local migration verification failed after {migration} (found {Describe(level)}).");
    }

    private static async Task ApplyAdditiveMigrationAsync(NpgsqlConnection connection, NpgsqlTransaction transaction,
        string migration, CancellationToken cancellationToken, params string[] tables)
    {
        await using var read = new NpgsqlCommand(
            "SELECT count(*)::int FROM unnest(@tables) AS names(name) WHERE to_regclass(name) IS NOT NULL", connection, transaction);
        read.Parameters.AddWithValue("tables", tables.Select(table => "public." + table).ToArray());
        var present = (int)(await read.ExecuteScalarAsync(cancellationToken) ?? -1);
        if (present == tables.Length) return;
        if (present != 0)
            throw new InvalidOperationException("Incomplete local database migration.");

        await ApplyMigrationResourceAsync(connection, transaction, migration, cancellationToken);
        if (!Equals(await read.ExecuteScalarAsync(cancellationToken), tables.Length))
            throw new InvalidOperationException("Local migration verification failed.");
    }

    private static async Task ApplyMigrationResourceAsync(NpgsqlConnection connection,NpgsqlTransaction transaction,
        string migration,CancellationToken cancellationToken)
    {
        using var file = typeof(ManagedSchemaUpgrade).Assembly.GetManifestResourceStream(migration)
            ?? throw new FileNotFoundException("Missing local migration.");
        using var reader = new StreamReader(file);
        var sql = (await reader.ReadToEndAsync(cancellationToken)).Trim();
        if (!sql.StartsWith("BEGIN;", StringComparison.Ordinal) || !sql.EndsWith("COMMIT;", StringComparison.Ordinal))
            throw new InvalidOperationException("Invalid local migration transaction.");
        await using var apply = new NpgsqlCommand(sql["BEGIN;".Length..^"COMMIT;".Length], connection, transaction);
        await apply.ExecuteNonQueryAsync(cancellationToken);
    }
}
