using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using HouseMix.OfflineFirst.Transport;
using Npgsql;

namespace HouseMix.OfflineFirst.Provisioner;

internal static class Program
{
    private const string DatabaseName = "housemix_local";
    private const string RuntimeRole = "housemix_runtime";
    private const int PostgreSqlPort = 5432;

    private static async Task<int> Main(string[] args)
    {
        if (!OperatingSystem.IsWindows())
        {
            Console.Error.WriteLine("Provisionamento disponível somente no Windows.");
            return 1;
        }

        if (args is ["--activation-worker"]) return await RunActivationWorkerAsync();
        if (args is ["--validate-schema"])
        {
            try
            {
                var schema = await LoadSchemaAsync();
                Console.WriteLine($"Pacote validado. {schema.Count} migrations locais disponíveis.");
                return 0;
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine($"Pacote incompleto: {Classify(exception)}");
                return 1;
            }
        }
        if (args is ["--prepare-station-lan"])
        {
            try
            {
                if (await new LocalDatabaseCredentialStore().LoadAsync() is null)
                    throw new InvalidOperationException("Provisioning is required before enabling the LAN.");
                await StationLanIdentity.ForCurrentUser().PrepareAsync();
                return 0;
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine($"House Mix LAN: {Classify(exception)}");
                return 1;
            }
        }
        var autonomous = args is ["--managed", _];
        if (args.Length != 0 && !autonomous)
        {
            Console.Error.WriteLine("Opção de provisionamento desconhecida.");
            return 2;
        }

        Console.WriteLine("HOUSE MIX — Preparação do banco local");
        var stationName = autonomous ? args[1].Trim() : ReadStationName();
        if (string.IsNullOrWhiteSpace(stationName) || stationName.Length > 160)
        {
            Console.Error.WriteLine("Informe um nome de rádio com até 160 caracteres.");
            return 2;
        }

        try
        {
            var managed = autonomous ? new ManagedPostgres(Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "postgres"))) : null;
            var port = managed?.Port ?? PostgreSqlPort;
            var credentialStore = new LocalDatabaseCredentialStore();
            if (await credentialStore.LoadAsync() is not null)
            {
                if (autonomous) return 0;
                throw new InvalidOperationException("Já existe uma credencial local provisionada.");
            }
            var schema = await LoadSchemaAsync();
            using var setupLock = managed?.AcquireSetupLock();
            if (managed is not null && await credentialStore.LoadAsync() is not null) return 0;
            var pendingAdmin = managed is null ? null : new LocalDatabaseCredentialStore(managed.PendingAdminPath);
            var pendingRuntime = managed is null ? null : new LocalDatabaseCredentialStore(managed.PendingRuntimePath);
            var adminPassword = pendingAdmin is null ? ReadAdministratorPassword()
                : await GetOrCreatePasswordAsync(pendingAdmin, "postgres", "postgres", port, managed!.IsInitialized);
            var runtimePassword = pendingRuntime is null ? GeneratePassword()
                : await GetOrCreatePasswordAsync(pendingRuntime, RuntimeRole, DatabaseName, port, managed!.IsInitialized);
            if (managed is not null)
            {
                if (!managed.IsInitialized) await managed.InitializeAsync(adminPassword);
                await managed.StartAsync();
            }
            var adminBuilder = new NpgsqlConnectionStringBuilder
            {
                Host = "127.0.0.1",
                Port = port,
                Database = "postgres",
                Username = "postgres",
                Password = adminPassword,
                SslMode = SslMode.Disable,
                Timeout = 5,
                CommandTimeout = 30,
                Pooling = false
            };

            await using (var admin = new NpgsqlConnection(adminBuilder.ConnectionString))
            {
                await admin.OpenAsync();
                if (managed is null)
                {
                    await EnsureFreshTargetAsync(admin);
                    await CreateRuntimeRoleAsync(admin, runtimePassword);
                    await CreateDatabaseAsync(admin);
                }
                else await PrepareManagedDatabaseAsync(admin, managed, runtimePassword);
            }

            var runtimeBuilder = new NpgsqlConnectionStringBuilder
            {
                Host = "127.0.0.1",
                Port = port,
                Database = DatabaseName,
                Username = RuntimeRole,
                Password = runtimePassword,
                SslMode = SslMode.Disable,
                Timeout = 5,
                CommandTimeout = 60
            };
            Guid tenantId;
            int postgresMajor;
            await using (var runtime = new NpgsqlConnection(runtimeBuilder.ConnectionString))
            {
                await runtime.OpenAsync();
                postgresMajor = runtime.PostgreSqlVersion.Major;
                await using var transaction = await runtime.BeginTransactionAsync();
                var existing = managed is null ? null : await TryReadCompletedStationAsync(runtime, transaction, stationName);
                if (existing is null)
                {
                    foreach (var migration in schema)
                    {
                        await using var command = new NpgsqlCommand(migration, runtime, transaction);
                        await command.ExecuteNonQueryAsync();
                    }
                    tenantId = await CreateTenantAsync(runtime, transaction, stationName);
                }
                else tenantId = existing.Value;
                await using var verify = new NpgsqlCommand(
                    "SELECT count(*) = 1 FROM public.tenants", runtime, transaction);
                if (await verify.ExecuteScalarAsync() is not true)
                    throw new InvalidOperationException("A validação da emissora local falhou.");
                await transaction.CommitAsync();
            }

            var connectionUri = $"postgres://{RuntimeRole}:{Uri.EscapeDataString(runtimePassword)}@127.0.0.1:{port}/{DatabaseName}";
            await credentialStore.SaveAsync(connectionUri, createOnly: true);
            await ConfigureBackupAsync(tenantId, postgresMajor, managed?.PgDumpPath);
            if (pendingAdmin is not null && pendingRuntime is not null)
            {
                await pendingAdmin.DeleteAsync();
                await pendingRuntime.DeleteAsync();
            }
            Console.WriteLine();
            Console.WriteLine("BANCO LOCAL CONFIGURADO COM SUCESSO.");
            Console.WriteLine("A credencial de execução foi protegida pelo DPAPI da conta Windows atual.");
            Console.WriteLine("O House Mix Desktop inicia a API local ao abrir nesta conta Windows.");
            Console.WriteLine("Mantenha o PostgreSQL em execução. Não compartilhe a senha administrativa.");
            return 0;
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine($"Falha no provisionamento: {Classify(exception)}");
            return 1;
        }
    }

    private static string? ReadStationName()
    {
        Console.Write("Nome da rádio: ");
        return Console.ReadLine()?.Trim();
    }

    private static string ReadAdministratorPassword()
    {
        Console.Write("Senha do administrador PostgreSQL (usuário postgres): ");
        var password = ReadSecret();
        return password.Length > 0 ? password : throw new ArgumentException("Senha administrativa obrigatória.");
    }

    private static string GeneratePassword() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(36))
        .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static async Task<string> GetOrCreatePasswordAsync(LocalDatabaseCredentialStore store, string role, string database, int port, bool initialized)
    {
        var previous = await store.LoadAsync();
        if (previous is not null) return Uri.UnescapeDataString(new Uri(previous).UserInfo.Split(':', 2)[1]);
        if (initialized) throw new InvalidOperationException("Credencial da preparação anterior indisponível.");
        var password = GeneratePassword();
        await store.SaveAsync($"postgres://{role}:{password}@127.0.0.1:{port}/{database}", createOnly: true);
        return password;
    }

    private static async Task PrepareManagedDatabaseAsync(NpgsqlConnection admin, ManagedPostgres managed, string runtimePassword)
    {
        await using var directory = new NpgsqlCommand("SHOW data_directory", admin);
        if (await directory.ExecuteScalarAsync() is not string actual ||
            !string.Equals(Path.GetFullPath(actual), managed.DataDirectory, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("A porta local pertence a outra instância PostgreSQL.");
        await using var role = new NpgsqlCommand("SELECT 1 FROM pg_roles WHERE rolname = 'housemix_runtime'", admin);
        if (await role.ExecuteScalarAsync() is null) await CreateRuntimeRoleAsync(admin, runtimePassword);
        await using var database = new NpgsqlCommand(
            "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = 'housemix_local'", admin);
        var owner = await database.ExecuteScalarAsync();
        if (owner is null) await CreateDatabaseAsync(admin);
        else if (owner is not RuntimeRole) throw new InvalidOperationException("O banco local tem um proprietário inesperado.");
    }

    private static async Task<Guid?> TryReadCompletedStationAsync(NpgsqlConnection runtime, NpgsqlTransaction transaction, string stationName)
    {
        await using var tables = new NpgsqlCommand(
            "SELECT to_regclass('public.tenants') IS NOT NULL, to_regclass('public.housemix_local_authority') IS NOT NULL", runtime, transaction);
        await using (var reader = await tables.ExecuteReaderAsync())
        {
            await reader.ReadAsync();
            if (!reader.GetBoolean(0) && !reader.GetBoolean(1)) return null;
            if (!reader.GetBoolean(0) || !reader.GetBoolean(1)) throw new InvalidOperationException("Schema existente não reconhecido.");
        }
        await using var query = new NpgsqlCommand("SELECT id FROM tenants WHERE display_name = @name", runtime, transaction);
        query.Parameters.AddWithValue("name", stationName);
        return await query.ExecuteScalarAsync() as Guid? ?? throw new InvalidOperationException("A emissora da preparação anterior é diferente.");
    }

    private static async Task EnsureFreshTargetAsync(NpgsqlConnection admin)
    {
        await using var roleExists = new NpgsqlCommand(
            "SELECT 1 FROM pg_roles WHERE rolname = @role", admin);
        roleExists.Parameters.AddWithValue("role", RuntimeRole);
        if (await roleExists.ExecuteScalarAsync() is not null)
            throw new InvalidOperationException("A conta housemix_runtime já existe; provisionamento interrompido.");

        await using var databaseExists = new NpgsqlCommand(
            "SELECT 1 FROM pg_database WHERE datname = @database", admin);
        databaseExists.Parameters.AddWithValue("database", DatabaseName);
        if (await databaseExists.ExecuteScalarAsync() is not null)
            throw new InvalidOperationException("O banco housemix_local já existe; nenhum dado foi alterado.");
    }

    private static async Task CreateRuntimeRoleAsync(NpgsqlConnection admin, string password)
    {
        await using var formatted = new NpgsqlCommand(
            "SELECT format('CREATE ROLE housemix_runtime WITH LOGIN PASSWORD %L', @password)", admin);
        formatted.Parameters.AddWithValue("password", password);
        var commandText = (string?)await formatted.ExecuteScalarAsync()
            ?? throw new InvalidOperationException("Não foi possível preparar a credencial do banco.");
        await using var command = new NpgsqlCommand(commandText, admin);
        await command.ExecuteNonQueryAsync();
    }

    private static async Task CreateDatabaseAsync(NpgsqlConnection admin)
    {
        await using var create = new NpgsqlCommand(
            "CREATE DATABASE housemix_local OWNER housemix_runtime", admin);
        await create.ExecuteNonQueryAsync();
    }

    private static async Task<List<string>> LoadSchemaAsync()
    {
        var schemaDirectory = Path.Combine(AppContext.BaseDirectory, "schema");
        var migrations = new List<string>();
        foreach (var fileName in new[]
        {
            "001_local_control_plane.sql",
            "002_one_time_device_enrollment.sql",
            "003_local_operator_auth.sql",
            "004_local_programs.sql",
            "005_local_station_import.sql",
            "006_local_station_media.sql",
            "007_local_music.sql",
            "008_local_music_import.sql",
            "009_local_music_catalog.sql",
            "010_local_music_blocked.sql",
            "011_local_authority_fence.sql",
            "012_local_scripts.sql",
            "013_local_commercial.sql",
            "014_local_interactivity.sql",
            "017_local_listener_votes.sql",
            "018_local_ad_campaigns.sql",
            "019_local_ads_reporting.sql",
            "020_local_presenter_catalog.sql",
            "021_local_operations_catalog.sql",
            "022_local_blitz_history.sql",
            "023_local_google_calendar.sql",
            "024_local_promo_screen.sql",
            "025_local_studio_catalog.sql",
            "026_local_studio_images.sql",
            "027_local_teleprompters.sql",
            "028_local_interaction_history.sql",
            "029_local_interaction_schedule.sql",
            "030_local_interaction_media.sql",
            "031_listener_vote_changes.sql",
            "032_local_telemetry.sql",
            "033_local_vmix.sql",
            "034_local_station_profile.sql",
            "035_local_station_settings.sql",
            "036_local_sorteios.sql",
            "037_local_audiencia.sql",
            "038_local_change_journal.sql",
            "039_local_channels.sql",
            "040_local_music_master.sql",
            "041_local_station_content.sql",
            "042_local_team_access.sql",
            "043_local_music_cleaning.sql",
            "044_local_vmix_scores.sql",
            "045_local_online.sql",
            "046_local_audience.sql"
        })
        {
            var path = Path.Combine(schemaDirectory, fileName);
            if (!File.Exists(path))
                throw new FileNotFoundException("Arquivo de schema do House Mix não encontrado.", path);
            var sql = await File.ReadAllTextAsync(path, Encoding.UTF8);
            // The SQL also runs standalone in CI. The provisioner owns one
            // transaction covering every migration and the initial tenant.
            var begin = Regex.Match(sql, @"(?m)^BEGIN;\r?$");
            var commit = Regex.Match(sql, @"(?m)^COMMIT;\s*\z");
            if (!begin.Success || !commit.Success || commit.Index <= begin.Index)
                throw new InvalidDataException($"Limites de transação inválidos em {fileName}.");
            migrations.Add(sql[(begin.Index + begin.Length)..commit.Index]);
        }
        return migrations;
    }

    private static async Task<Guid> CreateTenantAsync(NpgsqlConnection runtime, NpgsqlTransaction transaction, string stationName)
    {
        var slug = $"radio-{Guid.NewGuid():N}";
        await using var command = new NpgsqlCommand(
            "INSERT INTO tenants (slug, display_name, status) VALUES (@slug, @name, 'active') " +
            "RETURNING id", runtime, transaction);
        command.Parameters.AddWithValue("slug", slug);
        command.Parameters.AddWithValue("name", stationName);
        return (Guid)(await command.ExecuteScalarAsync() ?? throw new InvalidOperationException("A emissora local não foi criada."));
    }

    private static async Task ConfigureBackupAsync(Guid tenantId, int postgresMajor, string? bundledPgDump)
    {
        var pgDump = bundledPgDump ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            "PostgreSQL", postgresMajor.ToString(System.Globalization.CultureInfo.InvariantCulture), "bin", "pg_dump.exe");
        if (!File.Exists(pgDump))
        {
            Console.WriteLine("Backup automático aguarda o pg_dump compatível no diretório padrão do PostgreSQL.");
            return;
        }
        try
        {
            await new LocalBackupCredentialStore().CreateAsync(tenantId, pgDump);
        }
        catch (Exception exception) when (exception is UnauthorizedAccessException or IOException or CryptographicException)
        {
            Console.WriteLine("A credencial de backup não pôde ser criada. Credenciais anteriores foram preservadas.");
        }
    }

    private static string ReadSecret()
    {
        var builder = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter) break;
            if (key.Key == ConsoleKey.Backspace)
            {
                if (builder.Length > 0) builder.Length--;
                continue;
            }
            if (!char.IsControl(key.KeyChar)) builder.Append(key.KeyChar);
        }
        Console.WriteLine();
        return builder.ToString();
    }

    // The Electron side writes one JSON request to our stdin and reads JSON lines from our stdout. node must be
    // given those same streams: started without redirection and with CreateNoWindow it gets a new hidden console,
    // waits for console input forever and never answers (1.0.115 "Começar" failing with reason=runtime).
    // Bytes are passed through unchanged (UTF-8, no BOM); the exit code is node's. Cancelling ends this process tree.
    private static async Task<int> RunActivationWorkerAsync()
    {
        try
        {
            if (!Console.IsInputRedirected || !Console.IsOutputRedirected)
            {
                Console.Error.WriteLine("HOUSEMIX_WORKER_FAILURE:streams_not_redirected");
                return 2;
            }
            var url = await new LocalDatabaseCredentialStore().LoadAsync();
            if (url is null)
            {
                Console.Error.WriteLine("HOUSEMIX_WORKER_FAILURE:database_not_provisioned");
                return 2;
            }
            var target = new Uri(url);
            if (target.Host != "127.0.0.1" || target.Port != ManagedPostgres.DefaultPort)
            {
                Console.Error.WriteLine("HOUSEMIX_WORKER_FAILURE:database_not_local");
                return 2;
            }
            var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, ".."));
            var utf8 = new UTF8Encoding(false);
            var start = new System.Diagnostics.ProcessStartInfo(Path.Combine(root, "node", "node.exe"))
            {
                UseShellExecute = false, WorkingDirectory = root, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                StandardInputEncoding = utf8, StandardOutputEncoding = utf8, StandardErrorEncoding = utf8,
            };
            start.ArgumentList.Add(Path.Combine(root, "tools", "activate-station.mjs"));
            start.Environment.Clear();
            foreach (var k in new[] { "SystemRoot", "WINDIR", "LOCALAPPDATA", "TEMP", "TMP" })
                start.Environment[k] = Environment.GetEnvironmentVariable(k);
            start.Environment["HMD_LOCAL_DATABASE"] = url;
            using var worker = System.Diagnostics.Process.Start(start);
            if (worker is null)
            {
                Console.Error.WriteLine("HOUSEMIX_WORKER_FAILURE:node_not_started");
                return 2;
            }
            var input = Task.Run(async () =>
            {
                try { await Pump(Console.OpenStandardInput(), worker.StandardInput.BaseStream); }
                catch (IOException) { }
                finally { try { worker.StandardInput.Close(); } catch (IOException) { } }
            });
            var output = Pump(worker.StandardOutput.BaseStream, Console.OpenStandardOutput());
            var errors = Pump(worker.StandardError.BaseStream, Console.OpenStandardError());
            await worker.WaitForExitAsync();
            await Task.WhenAll(output, errors);
            return worker.ExitCode;
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine($"HOUSEMIX_WORKER_FAILURE:{Classify(exception)}");
            return 1;
        }
    }

    // Copies as bytes arrive, flushing each piece so progress lines are seen at once.
    private static async Task Pump(Stream from, Stream to)
    {
        var buffer = new byte[16384];
        int read;
        while ((read = await from.ReadAsync(buffer)) > 0)
        {
            await to.WriteAsync(buffer.AsMemory(0, read));
            await to.FlushAsync();
        }
    }

    private static string Classify(Exception exception) => exception switch
    {
        NpgsqlException => "postgresql_indisponivel_ou_credenciais_invalidas",
        UnauthorizedAccessException => "acesso_negado_ao_armazenamento_local",
        CryptographicException => "falha_dpapi",
        IOException => "falha_ao_ler_schema",
        _ => "erro_de_configuracao"
    };
}
