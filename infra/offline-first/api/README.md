# House Mix local API

The Desktop can opt in to the local snapshot API. The default listener binds to loopback and the API is independent of House Mix Web and Lovable Cloud.

## Run locally

From the repository root, install the existing project dependencies, then:

```powershell
Copy-Item infra/offline-first/api/.env.example infra/offline-first/api/.env
# Set DATABASE_URL to the disposable local PostgreSQL instance.
$env:DATABASE_URL = "postgres://housemix_dev:YOUR_DB_PASSWORD@127.0.0.1:55432/housemix_local"
node infra/offline-first/api/server.mjs
```

Apply local schema migrations 001 through 003 in order before testing the complete API, including offline operators.

## Network exposure safety gate

The main listener always uses `127.0.0.1`. Any other `HOUSEMIX_API_HOST` value causes startup to fail, including private LAN addresses and `0.0.0.0`. Setting `HOUSEMIX_ALLOW_LAN=true` does not bypass this guard.

Optional HTTPS transport can now be exercised on loopback only by setting `HOUSEMIX_API_TLS=true`, `HOUSEMIX_TLS_CERT_FILE` and `HOUSEMIX_TLS_KEY_FILE` to a matching PEM certificate/private-key pair. TLS enforces a minimum of TLS 1.2. With TLS unset, the existing loopback-only HTTP development mode remains unchanged. Invalid or incomplete TLS configuration fails startup.

The separate snapshot listener stays disabled by default. Its network acceptance includes trusted server certificates, firewall restrictions and verification on distinct devices. See the [LAN security gate](../LAN-SECURITY-GATE.md) before enabling it. The main listener retains enrollment, operator sessions and the general journal.

## Issue a one-time enrollment token

Run this only on the local server/administrator machine, with DATABASE_URL set:

```powershell
node infra/offline-first/api/scripts/issue-enrollment-token.mjs <tenant-slug> <primary_server|workstation|standby_server> [ttl-minutes]
```

The command creates a cryptographically random 256-bit token, stores only its SHA-256 hash, binds it to one active tenant and one device role, and defaults to a 60-minute expiry. TTL is limited to 5–1440 minutes. The plaintext token is displayed once; deliver it through a secure channel and do not log or commit it.

## Manage enrolled devices

Run these commands only on the local server/administrator machine with DATABASE_URL set:

```powershell
# List devices belonging to one tenant (credential hashes are never displayed)
node infra/offline-first/api/scripts/manage-devices.mjs list <tenant-slug>

# Revoke a device immediately
node infra/offline-first/api/scripts/manage-devices.mjs revoke <tenant-slug> <device-uuid>
```

The revoke command requires both the tenant slug and device UUID, rejects cross-tenant identifiers, runs in a transaction, and writes one `device.revoked` audit event. Repeating the command is safe and reports `already_revoked`. Revoked device keys stop authenticating immediately. This is a local operator CLI, not a remote admin endpoint or user-facing management screen.

## Endpoints

- `GET /health`: process/database health; no customer data.
- `POST /v1/devices/enroll`: body includes `enrollment_token`, a client-generated cryptographically random `device_key` (32+ chars), and `label`. Tenant and role are taken from the grant, never from client-supplied fields.
- `GET /v1/me`: requires `Authorization: Bearer <device_key>`.
- `POST /v1/sync/outbox`: writes events under the authenticated device's tenant. The same device receives the existing acknowledgement when it repeats an identical event with the same key. A conflicting reuse returns 409. Success acknowledges a committed journal entry.
- `GET /v1/sync/changes`: paginates the authenticated tenant's change feed with an opaque cursor; page size is limited to 1–250. Persist `checkpoint_cursor` after applying an entire page, even when `has_more` is false. `next_cursor` remains the pagination signal for existing callers. An empty response echoes the last checkpoint.
- With `wait_ms=1..25000`, an empty page can wait for a committed event for that tenant and then re-check authorization. A timed-out wait returns an empty page. On 429, honor `Retry-After`. The bounded wait uses a single API process; other writers become visible on the next read. Keep cursors and acknowledgements per device and tenant.
- `POST /v1/weather-snapshot` accepts a bounded weather XML snapshot from an enrolled primary for its own tenant. A repeated key acknowledges the identical snapshot. `GET /v1/weather-snapshot?station=...` returns a recent snapshot from an active primary to a device enrolled in that tenant. A missing or stale snapshot returns 404. These snapshots use the existing journal and remain separate from the general change feed.
- `POST /v1/xml-snapshot` and `GET /v1/xml-snapshot?station=...&filename=...` extend that contract to a fixed, allowlisted set of feeds. The filename is part of the journal key and each snapshot expires after 10 seconds. During a repair, a reader can set `wait_ms=600` to briefly wait for a commit from the primary. Revocation is checked again before reading after a wait.
- For the gated deployment, the candidate TLS snapshot listener has separate settings for its assigned private address, admitted CIDRs, certificate and key. The default remains loopback-only. Follow [LAN acceptance](../LAN-SECURITY-GATE.md) before configuring the private listener.
- Exactly one active primary is authoritative for snapshots per station in a local database. The oldest active enrolled primary wins, with ID as the tie breaker. Revoking the current primary is an explicit administrative operation. The newly eligible primary's snapshots become available after it publishes, and the revoked primary's previous payloads remain in the journal.
- The Desktop retains definite payload rejections and idempotency conflicts in its encrypted outbox. The queue continues processing later snapshots. Transport failures, access failures and clock skew remain pending. The diagnostic snapshot exposes the rejection count. Preserve the encrypted file and its original device configuration for recovery.

Enrollment tokens are single-use, expire, can be revoked by setting `revoked_at`, and cannot enroll a second device. If the enrollment response is lost, the same token + same device key safely returns the already-created device; a different key is rejected.

## Current limitations — do not use with customer data

- Token issuance is a local operator/DB action, not yet an authenticated admin UI or remote identity system.
- No LAN binding, Desktop certificate trust/hostname validation, workstation pairing UX, operator login, full credential rotation UX, conflict resolution, backup scheduler, or standby failover yet.
- Device keys must be generated with a cryptographically secure random generator and stored securely by the future Desktop shell; never hardcode them.
- SHA-256 is used only to hash high-entropy random tokens and device keys, not human passwords.
- API is not exposed to browsers and must not receive requests from untrusted origins.
- This prototype is a milestone for local API contract validation, not a production server.

## Offline operator-login foundation (migration 003)

Apply `schema/003_local_operator_auth.sql` **only to a disposable local database** after 001 and 002. The API adds:

- `POST /v1/operators/provision` — primary-server device credential only; initial, one-time provisioning of a locally managed operator with a strong password (scrypt, random salt, never plaintext).
- `POST /v1/operators/login` — previously provisioned users can sign in against the local database without reaching Supabase. Requires the enrolled device's Bearer key. Lockout after repeated invalid passwords.
- `GET /v1/operators/session` — validates the locally issued token, bound to the tenant and device, with expiry.
- `POST /v1/operators/logout` — revokes the local session; never deletes user data.

**IMPORTANT:** These are new API capabilities, not yet wired to the shipped HMD login UI, and do not make the existing Electron interface fully offline. No production users were migrated. Cloud-verified roster updates at midnight, offline user bootstrap from valid web login, LAN pairing/TLS, complete application-record storage, local authority, backup/restore, and tested Desktop integration remain required. The service is deliberately loopback-only, must not be deployed as LAN or receive real customer data yet. Do not copy Supabase password hashes or service keys into the Desktop.

## Lote de continuidade: backup e Gateway candidato (opt-in)

- `scripts/run-backup-cycle.mjs`: executa um ciclo por chamada, com backup local diário quando devido, recibo autenticado e cópia opcional do último arquivo cifrado para um diretório já montado. O orçamento de transferência por execução começa em zero. O backup local não depende do destino; nenhuma retenção destrutiva nem promoção automática. Requer credenciais provisionadas por mecanismo seguro, diretório dedicado com ACL, volume que suporte publicação atômica e agendamento externo sob conta de serviço. Não ativar sobre dados reais antes de ensaio de restauração e de espaço/disco. Um lock órfão exige análise manual. Uma cópia de arquivo não é réplica transacional nem failover.
- `scripts/publish-music-gateway.mjs` e `scripts/run-music-gateway.mjs`: contrato experimental de saída para música pública, por emissora e geração de autoridade provisionada. O publisher espera evento na API local (até 25 s, heartbeat WAN em repouso) e envia somente metadados públicos assinados por Ed25519 para URL HTTPS explícita. O receiver usa uma chave pública e estado persistente, recusa rollback, outra geração, adulteração e cursor divergente; não acessa o banco da emissora. O endpoint público sinaliza indisponibilidade após 90 s sem pacote válido. Não instalar em produção sem proxy HTTPS, ACL, chaves por autoridade, limites, teste de retomada e revisão do contrato do Nexo Player. Ainda não integra o HMO, Nexo Player ou Super Admin reais. O receiver é de uma emissora por processo; geração não constitui fencing completo de dois bancos.
- Renovação opcional da sessão do principal: exige flag `HOUSEMIX_PRIMARY_SESSION_RENEWAL_APPROVED=true` no servidor e cliente, credencial válida, dispositivo principal ativo e papel operacional. O token não é renovado após revogação ou expiração. O HMD tenta renovar a cada 30 minutos sem guardar senha. Uma indisponibilidade longa ainda exige reautenticação. Nenhuma permissão administrativa extra é concedida.

- `scripts/restore-station-staging.mjs`: restauração exclusivamente em banco novo `housemix_restore_<32hex>` previamente criado em cluster loopback separado. Recebe SHA-256/bytes/ID de um recibo independente e chave provisionada por canal seguro, verifica antes de escrever e novamente durante streaming. Não gera arquivo de texto claro, não usa `--clean` ou `--create`, não altera o banco ativo e nunca promove. Em erro, manter o destino isolado e revisar; não limpar automaticamente. Exige `HOUSEMIX_RESTORE_STAGING_APPROVED=true` e homologação antes de usar arquivos de clientes.

## Autoridade A/B/C (candidato; não habilitar sem homologação)

- `run-authority-gateway.mjs` roda exclusivamente em loopback, atrás de proxy HTTPS existente que encaminhe `/housemix-gateway/` removendo esse prefixo. Configure arquivo JSON de estações (array de objetos `{slug,tenantId,ownerId,keys:{A:"/caminho/public.pem",B:"...",C:"..."}}`), três pares Ed25519 distintos por emissora, chave administrativa separada e token aleatório de pelo menos 43 caracteres fora de Git, em armazenamento privado. Não expor chave privada ou token ao Player. Receptor requer aprovação explícita e diretório persistente com ACL, processo único, proteção de backup/rollback de estado e limites do proxy. Remover flag inicial A depois de provisionar. Não criar serviço pago automaticamente.
- Inicialização A: CLI `station-authority.mjs initialize` no banco local de uma emissora, flags APPROVED e INITIAL_A_APPROVED, identidade e credenciais locais. Em transferência planejada, parar captura/consumidores, drenar filas e registrar pendências; CLI `freeze` em A com destino B/C. Gerar backup cifrado após fence, restaurar em cluster separado e manter origem congelada. Configurar banco candidato como housemix_local no cluster novo, sem nenhum cliente conectado; executar `ready` no destino usando prova assinada da origem e sua chave pública. Em Super Admin, fornecer JSONs frozen/ready; salvar grant. Executar `activate` no destino com chave pública administrativa, chave do nó e prova ready. Só então iniciar serviços locais e publisher com nova geração. Não reutilizar chaves entre planos. Para voltar a A, restaurar a versão mais recente em novo destino e repetir o fluxo, nunca reativar cópia antiga. Se o principal não puder confirmar freeze, não há promoção automática; preservar a segurança e escalar recuperação com isolamento físico. A CLI não provisiona hosts nem restaura arquivos externos automaticamente.
- Player Web/OTT: `VITE_HOUSEMIX_GATEWAY_STATIONS` lista de slugs explicitamente aprovados; `VITE_HOUSEMIX_AUTHORITY_ADMIN_ENABLED=true` libera botão no cabeçalho Super Admin. TV nativa: `NEXO_TV_GATEWAY_ORIGIN` origem HTTPS e `NEXO_TV_GATEWAY_STATIONS` lista, definidos no build. Flags vazias preservam produção. Gateway musical não substitui bootstrap/configuração, contas, interatividade, histórico e demais serviços do Player. Exige homologação de Smart Sync e Smart Break em rede real antes de ativação. 

- Emergência: somente após isolamento físico do principal (desligar e impedir religamento/uso da base antiga), restaurar o último backup verificado em database staging independente. A CLI `emergency-ready` exige nome staging e aprovação de restore, plano anterior e geração atual. Confirme a perda potencial dos dados posteriores ao backup no painel, registre quem isolou a máquina, emita grant emergencial separado e ative exclusivamente no destino. O recibo de prontidão é uma declaração do operador/nó, não prova independente da integridade de backup ou da condição física da origem. Nunca utilizar um timeout como prova. A máquina antiga deve permanecer em quarentena até receber restauração da nova autoridade. Autorização em lote é individual por estação, sem atomicidade entre emissoras. Nenhuma operação de produção foi realizada.

- Acesso administrativo de contingência: `/housemix-contingencia` no site HTTPS com a flag administrativa habilitada, independentemente do AuthProvider. A credencial fica apenas em memória na sessão do painel, nunca em localStorage. Para `emergency-ready`, forneça `HOUSEMIX_AUTHORITY_RESTORE_RECEIPT_FILE` (saída JSON da restauração isolada), `HOUSEMIX_RESTORE_ARCHIVE` e a chave/limite de backup provisionados. O arquivo cifrado é autenticado novamente e o recibo deve corresponder ao banco staging; esta verificação não dispensa isolamento físico nem conferência operacional do destino.
