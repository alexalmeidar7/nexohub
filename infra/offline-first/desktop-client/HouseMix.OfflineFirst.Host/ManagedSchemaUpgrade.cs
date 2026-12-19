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
        await using var campaigns = new NpgsqlCommand(
            "SELECT count(*)::int FROM pg_constraint WHERE (conrelid,conname) IN " +
            "(('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v2_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v2_check')," +
            " ('public.housemix_station_media'::regclass,'housemix_station_media_mime_v2_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v3_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v4_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v5_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v6_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v7_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v8_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v9_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v10_check')," +
            " ('public.housemix_commercial_records'::regclass,'housemix_commercial_records_domain_v11_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v10_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v9_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v8_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v7_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v6_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v5_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v4_check')," +
            " ('public.housemix_commercial_imports'::regclass,'housemix_commercial_imports_domain_v3_check'))", connection, transaction);
        var campaignConstraints = (int)(await campaigns.ExecuteScalarAsync(cancellationToken) ?? -1);
        if (campaignConstraints == 0) {
            await ApplyMigrationResourceAsync(connection, transaction, "018_local_ad_campaigns.sql", cancellationToken);
            campaignConstraints = (int)(await campaigns.ExecuteScalarAsync(cancellationToken) ?? -1);
        }
        if (campaignConstraints != 3) throw new InvalidOperationException("Incomplete local campaigns migration.");
        await ApplyAdditiveMigrationAsync(connection, transaction, "019_local_ads_reporting.sql", cancellationToken,
            "housemix_ads_report_sources", "housemix_ads_report_events");
        await using var presenters = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname IN ('housemix_commercial_records_domain_v4_check','housemix_commercial_records_domain_v5_check','housemix_commercial_records_domain_v6_check','housemix_commercial_records_domain_v7_check','housemix_commercial_records_domain_v8_check','housemix_commercial_records_domain_v9_check','housemix_commercial_records_domain_v10_check','housemix_commercial_records_domain_v11_check'))", connection, transaction);
        if (!Equals(await presenters.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "020_local_presenter_catalog.sql", cancellationToken);
        await using var operations = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname IN ('housemix_commercial_records_domain_v5_check','housemix_commercial_records_domain_v6_check','housemix_commercial_records_domain_v7_check','housemix_commercial_records_domain_v8_check','housemix_commercial_records_domain_v9_check','housemix_commercial_records_domain_v10_check','housemix_commercial_records_domain_v11_check'))", connection, transaction);
        if (!Equals(await operations.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "021_local_operations_catalog.sql", cancellationToken);
        await using var history = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname IN ('housemix_commercial_records_domain_v6_check','housemix_commercial_records_domain_v7_check','housemix_commercial_records_domain_v8_check','housemix_commercial_records_domain_v9_check','housemix_commercial_records_domain_v10_check','housemix_commercial_records_domain_v11_check'))", connection, transaction);
        if (!Equals(await history.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "022_local_blitz_history.sql", cancellationToken);
        await ApplyAdditiveMigrationAsync(connection, transaction, "023_local_google_calendar.sql", cancellationToken,
            "housemix_google_calendar_links");
        await using var promoScreen = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname IN ('housemix_commercial_records_domain_v7_check','housemix_commercial_records_domain_v8_check','housemix_commercial_records_domain_v9_check','housemix_commercial_records_domain_v10_check','housemix_commercial_records_domain_v11_check'))", connection, transaction);
        if (!Equals(await promoScreen.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "024_local_promo_screen.sql", cancellationToken);
        await using var studioCatalog = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname IN ('housemix_commercial_records_domain_v8_check','housemix_commercial_records_domain_v9_check','housemix_commercial_records_domain_v10_check','housemix_commercial_records_domain_v11_check'))", connection, transaction);
        if (!Equals(await studioCatalog.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "025_local_studio_catalog.sql", cancellationToken);
        await using var studioImages = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname IN ('housemix_commercial_records_domain_v9_check','housemix_commercial_records_domain_v10_check','housemix_commercial_records_domain_v11_check'))", connection, transaction);
        if (!Equals(await studioImages.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "026_local_studio_images.sql", cancellationToken);
        await using var teleprompters = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname IN ('housemix_commercial_records_domain_v10_check','housemix_commercial_records_domain_v11_check'))", connection, transaction);
        if (!Equals(await teleprompters.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "027_local_teleprompters.sql", cancellationToken);
        await using var interactionHistory = new NpgsqlCommand(
            "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.housemix_commercial_records'::regclass " +
            "AND conname='housemix_commercial_records_domain_v11_check')", connection, transaction);
        if (!Equals(await interactionHistory.ExecuteScalarAsync(cancellationToken), true))
            await ApplyMigrationResourceAsync(connection, transaction, "028_local_interaction_history.sql", cancellationToken);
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
        await ApplyAdditiveMigrationAsync(connection, transaction, "032_station_access.sql", cancellationToken,
            "housemix_access_log", "housemix_access_policy");
        await ApplyAdditiveMigrationAsync(connection, transaction, "033_authority_takeover.sql", cancellationToken,
            "housemix_authority_takeovers");
        await ApplyAdditiveMigrationAsync(connection, transaction, "034_authority_row_journal.sql", cancellationToken,
            "housemix_return_pending", "housemix_return_runs", "housemix_return_divergence");
        await transaction.CommitAsync(cancellationToken);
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
