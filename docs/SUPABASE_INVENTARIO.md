# Inventário do Supabase por módulo e ordem de migração

Data: 19/12/2026. Base: `backup/housemix-1.0.105-local-20261218` (b22d0b9). O documento foi produzido sem nenhuma chamada ao Supabase e sem nenhuma alteração de produção.

## Método e limites

- Fonte: `node scripts/audit-housemix-cloud.mjs --modules`. É uma análise estática de 926 arquivos `.ts/.tsx/.js/.mjs/.cjs/.kt/.java/.cs/.html`, sem testes, `dist` e `node_modules`. Sem a opção `--modules`, o script produz a mesma saída anterior.
- Atribuição a módulos:
  - O **HMO web** é tudo o que `src/main.tsx` alcança pelo grafo de importação, incluindo `import()` dinâmico. A travessia para nos pontos de entrada dos outros módulos, para que uma rota que leva ao Player não conte como uso do HMO.
  - **HMD Desktop**: `LocalHouseMixWorkspace.tsx`, `offline-pilot.tsx`, `desktop/`, `nexo-preview/` e `infra/offline-first/`, exceto o Gateway.
  - **Locutor**: `locutor-entry.tsx` e `Promocoes.tsx`.
  - **Player Web**: `pages/player/*`, `Player.tsx` e `PlayerApp.tsx`.
  - **Mobile**: `PairPage.tsx`, `mobileLivePlaylist.ts` e `products/`.
  - **Gateway**: arquivos `gateway*` da API local, `src/lib/houseMixGateway.ts` e `tools/`.
  - **Fire TV nativa** e **Edge functions** pela pasta.
  - Um arquivo compartilhado conta em todos os módulos que o alcançam.
- Padrões contados:
  - `.from("tabela")` e `/rest/v1/tabela`;
  - `storage.from("bucket")` e `/storage/v1/object/...`;
  - `functions.invoke("nome")` e `/functions/v1/nome`;
  - `.rpc("nome")`;
  - `postgres_changes` com `table:`;
  - métodos `auth.*`.
- Uma ocorrência estática **não mede volume nem prova execução**. Nomes montados em tempo de execução não aparecem. O código Kotlin da Fire TV monta URLs dinamicamente e por isso está subcontado. Antes de qualquer desligamento, medir requisições e bytes por módulo em janelas equivalentes, como exige o `AGENTS.md`.
- Uma tabela "já importada" é copiada para o PostgreSQL local por `activation-cloud.mjs`. Isso não quer dizer que o módulo já leia a cópia local.

## Resultado gerado

| Módulo | Arquivos alcançados | Com chamada | Tabelas já importadas | Tabelas só remotas | Buckets | Edge functions | RPC | Realtime (tabelas) | Auth (métodos) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| HMO web | 431 | 164 | 21 | 58 | 7 | 57 | 23 | 19 | 12 |
| HMD Desktop | 341 | 53 | 18 | 16 | 4 | 22 | 2 | 9 | 7 |
| Locutor | 96 | 26 | 11 | 9 | 4 | 8 | 1 | 7 | 8 |
| Player Web | 186 | 56 | 7 | 14 | 3 | 23 | 15 | 3 | 9 |
| Fire TV nativa | 55 | 3 | 0 | 0 | 1 | 0 | 4 | 0 | 0 |
| Mobile | 47 | 18 | 0 | 9 | 3 | 9 | 10 | 4 | 7 |
| Gateway | 12 | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| Edge functions | 124 | 83 | 17 | 57 | 5 | 3 | 11 | 0 | 6 |

### HMO web

- **Tabelas já importadas pelo HMD:** `agenda_eventos`, `agenda_participantes`, `apresentadores`, `batalhas_agendadas`, `blitz_promocionais`, `blitz_promocionais_historico`, `cenario_estudio_grupos`, `cenario_estudio_tvs`, `cenario_estudio_web`, `empresa_config`, `enquetes_agendadas`, `housemix_station_primary`, `logos_patrocinadores`, `player_ads_campaigns`, `player_ads_events`, `programas`, `promocoes`, `quiz_agendados`, `roteiros`, `testemunhais`, `user_settings`
- **Tabelas sem equivalente local:** `admin_messages`, `audiencia_amostras`, `audiencia_historico`, `available_modules`, `broadcast_aseguir_pulses`, `broadcast_assuntos`, `client_modules`, `comercial_preroll`, `custom_news_sites`, `custom_vmix_buttons`, `housemix_interaction_history`, `housemix_station_devices`, `housemix_sync_revisions`, `infomusic`, `infomusic_excecoes`, `link_bio_ads`, `link_bio_pages`, `music_curiosity_catalog`, `music_likes`, `music_likes_youtube_cache`, `musicas_tocadas`, `news_cache`, `ouvintes`, `planos`, `player_chat_messages`, `player_listener_friendships`, `player_listener_profiles`, `preset_commands`, `profiles`, `programa_automacoes`, `prompt_templates`, `selected_cotacoes`, `selected_news`, `shopping_products`, `site_banners`, `site_categorias`, `site_config`, `site_deploy_config`, `site_deploy_history`, `site_noticias`, `sorteio_premio_programas`, `sorteio_premios`, `sorteio_sorteios`, `streaming_channels`, `sub_users`, `teleprompters`, `tv_pairing_events`, `user_roles`, `video_editor_assets`, `vmix_button_interactions`, `vmix_connections`, `vmix_switcher_categorias`, `wa_broadcasts`, `wa_contacts`, `wa_flows`, `wa_messages`, `watch_history`, `xml_upload_history`
- **Buckets:** `comercial`, `empresa-assets`, `entregas`, `hm-social-media`, `programas`, `shopping`, `xml-files`
- **Edge functions:** `count-stream-listeners`, `count-video-viewers`, `entrega-premio`, `execute-vmix-commands`, `fetch-artist-image`, `fetch-lyrics`, `fetch-rss`, `fetch-rss-titles`, `fetch-social-followers`, `fetch-stocks`, `fetch-traffic`, `fetch-weather`, `format-whatsapp`, `generate-automated-roteiro`, `get-music-curiosity`, `google-calendar-auth`, `google-calendar-disconnect`, `manage-sub-users`, `nexo-tv-device`, `player-heartbeat`, `probe-stream-xpath`, `public-cenario-data`, `public-music-history`, `public-player-ads`, `public-player-data`, `public-promo-data`, `refresh-news-cache`, `roteiro-image`, `roteiro-smart-png`, `roteiro-xml`, `send-billing-email`, `send-whatsapp`, `serve-json-broadcast`, `serve-xml-batalha`, `serve-xml-broadcast`, `serve-xml-cenarios-estudio`, `serve-xml-enquete`, `serve-xml-geral`, `serve-xml-logos`, `serve-xml-quiz`, `serve-xml-roteiro-estudio`, `serve-xml-tempo`, `site-publish`, `social-integrations`, `transform-logo`, `trigger-broadcast-aseguir`, `tv-pair-create`, `tv-pair-redeem`, `tv-pair-status`, `vmix-bridge-pairing`, `vmix-bridge-status`, `vmix-preview-ice`, `vmix-proxy`, `whatsapp-broadcast`, `whatsapp-connect`, `whatsapp-send`, `youtube-search`
- **RPC:** `cleanup_comercial`, `expire_overdue_sorteios`, `get_player_poll_results`, `get_player_poll_vote`, `get_public_broadcast_assuntos`, `housemix_register_station_device`, `housemix_rename_station_device`, `housemix_select_station_primary`, `is_ouvinte_banido`, `nexo_mobile_promotion_list`, `nexo_profile_history_reward`, `nexo_profile_points_total`, `nexo_save_tv_product`, `nexo_smart_analytics_report`, `nexo_v24_top10_list`, `nexo_v24_top10_mutate`, `nexo_v25_chat_action`, `nexo_v25_chat_feed`, `nexo_v25_listener_ranking`, `nexo_v25_ranking_hidden`, `nexo_v25_ranking_privacy`, `player_tv_chat_is_active`, `submit_player_poll_vote`
- **Realtime:** `admin_messages`, `agenda_eventos`, `apresentadores`, `broadcast_aseguir_pulses`, `housemix_station_devices`, `housemix_station_primary`, `infomusic`, `infomusic_excecoes`, `musicas_tocadas`, `ouvintes`, `player_chat_messages`, `programas`, `promocoes`, `sorteio_sorteios`, `teleprompters`, `user_settings`, `vmix_button_interactions`, `wa_contacts`, `wa_messages`
- **Auth:** `getSession`, `getUser`, `initialize`, `onAuthStateChange`, `refreshSession`, `resetPasswordForEmail`, `setSession`, `signInWithOAuth`, `signInWithPassword`, `signOut`, `updateUser`, `verifyOtp`

### HMD Desktop

- **Tabelas já importadas pelo HMD:** `agenda_eventos`, `agenda_participantes`, `apresentadores`, `blitz_promocionais`, `blitz_promocionais_historico`, `cenario_estudio_grupos`, `cenario_estudio_tvs`, `cenario_estudio_web`, `empresa_config`, `enquetes_agendadas`, `logos_patrocinadores`, `player_ads_campaigns`, `player_ads_events`, `programas`, `promocoes`, `roteiros`, `testemunhais`, `user_settings`
- **Tabelas sem equivalente local:** `audiencia_historico`, `broadcast_aseguir_pulses`, `broadcast_assuntos`, `custom_news_sites`, `custom_vmix_buttons`, `housemix_sync_revisions`, `infomusic_excecoes`, `news_cache`, `player_chat_messages`, `player_listener_profiles`, `profiles`, `prompt_templates`, `streaming_channels`, `sub_users`, `teleprompters`, `user_roles`
- **Buckets:** `comercial`, `empresa-assets`, `programas`, `xml-files`
- **Edge functions:** `count-stream-listeners`, `count-video-viewers`, `fetch-artist-image`, `fetch-rss`, `fetch-rss-titles`, `fetch-stocks`, `fetch-traffic`, `fetch-weather`, `google-calendar-auth`, `google-calendar-disconnect`, `public-blitz-data`, `public-cenario-data`, `public-player-data`, `public-promo-data`, `refresh-news-cache`, `roteiro-image`, `roteiro-smart-png`, `roteiro-xml`, `serve-json-broadcast`, `serve-xml-logos`, `transform-logo`, `trigger-broadcast-aseguir`
- **RPC:** `cleanup_comercial`, `nexo_mobile_promotion_list`
- **Realtime:** `blitz_promocionais`, `broadcast_aseguir_pulses`, `custom_vmix_buttons`, `logos_patrocinadores`, `programas`, `promocoes`, `teleprompters`, `testemunhais`, `user_settings`
- **Auth:** `getSession`, `getUser`, `onAuthStateChange`, `refreshSession`, `setSession`, `signOut`, `user`

### Locutor

- **Tabelas já importadas pelo HMD:** `agenda_eventos`, `apresentadores`, `blitz_promocionais`, `cenario_estudio_grupos`, `cenario_estudio_tvs`, `empresa_config`, `logos_patrocinadores`, `programas`, `promocoes`, `testemunhais`, `user_settings`
- **Tabelas sem equivalente local:** `audiencia_historico`, `custom_vmix_buttons`, `infomusic_excecoes`, `player_chat_messages`, `player_listener_profiles`, `profiles`, `streaming_channels`, `sub_users`, `user_roles`
- **Buckets:** `comercial`, `empresa-assets`, `programas`, `xml-files`
- **Edge functions:** `count-stream-listeners`, `count-video-viewers`, `fetch-rss`, `fetch-rss-titles`, `fetch-weather`, `public-blitz-data`, `public-player-data`, `public-promo-data`
- **RPC:** `nexo_mobile_promotion_list`
- **Realtime:** `blitz_promocionais`, `custom_vmix_buttons`, `logos_patrocinadores`, `programas`, `promocoes`, `testemunhais`, `user_settings`
- **Auth:** `getSession`, `getUser`, `onAuthStateChange`, `refreshSession`, `resetPasswordForEmail`, `setSession`, `signInWithPassword`, `signOut`

### Player Web

- **Tabelas já importadas pelo HMD:** `apresentadores`, `batalhas_agendadas`, `empresa_config`, `enquetes_agendadas`, `logos_patrocinadores`, `programas`, `user_settings`
- **Tabelas sem equivalente local:** `comercial_preroll`, `infomusic_excecoes`, `music_likes`, `music_likes_youtube_cache`, `musicas_tocadas`, `player_chat_messages`, `player_listener_friendships`, `player_listener_profiles`, `profiles`, `shopping_products`, `streaming_channels`, `sub_users`, `user_roles`, `watch_history`
- **Buckets:** `comercial`, `empresa-assets`, `xml-files`
- **Edge functions:** `check-listener-registration`, `fetch-artist-image`, `fetch-lyrics`, `fetch-rss`, `fetch-rss-titles`, `fetch-weather`, `get-music-curiosity`, `nexo-tv-device`, `player-heartbeat`, `public-cenario-data`, `public-enquete-ativa`, `public-music-history`, `public-player-ads`, `public-player-data`, `serve-xml-batalha`, `shorten-url`, `sync-listener-points`, `tv-pair-create`, `tv-pair-redeem`, `tv-pair-status`, `tv-pair-track`, `youtube-playlist`, `youtube-search`
- **RPC:** `get_player_music_like_points`, `get_player_poll_results`, `get_player_poll_vote`, `nexo_profile_history_reward`, `nexo_profile_points_total`, `nexo_save_tv_product`, `nexo_v24_top10_list`, `nexo_v24_top10_mutate`, `nexo_v25_chat_action`, `nexo_v25_chat_feed`, `nexo_v25_listener_ranking`, `nexo_v25_ranking_hidden`, `nexo_v25_ranking_privacy`, `player_tv_chat_is_active`, `submit_player_poll_vote`
- **Realtime:** `musicas_tocadas`, `player_chat_messages`, `user_settings`
- **Auth:** `exchangeCodeForSession`, `getSession`, `getUser`, `onAuthStateChange`, `refreshSession`, `setSession`, `signInWithOAuth`, `signOut`, `verifyOtp`

### Fire TV nativa

- **Tabelas já importadas pelo HMD:** —
- **Tabelas sem equivalente local:** —
- **Buckets:** `comercial`
- **Edge functions:** —
- **RPC:** `get_player_poll_results`, `get_player_poll_vote`, `nexo_smart_analytics_batch`, `nexo_tv_active_battle_v24`
- **Realtime:** —
- **Auth:** —

### Mobile

- **Tabelas já importadas pelo HMD:** —
- **Tabelas sem equivalente local:** `music_likes`, `nexo_listener_nudges`, `nexo_tv_saved_products`, `player_chat_messages`, `player_listener_friendships`, `player_listener_profiles`, `profiles`, `site_categorias`, `site_noticias`
- **Buckets:** `comercial`, `empresa-assets`, `xml-files`
- **Edge functions:** `fetch-artist-image`, `fetch-rss`, `fetch-rss-titles`, `fetch-weather`, `public-player-ads`, `public-player-data`, `public-promo-data`, `tv-pair-claim`, `tv-pair-track`
- **RPC:** `nexo_mobile_promotion_enroll`, `nexo_mobile_promotion_status`, `nexo_mobile_promotions_page`, `nexo_mobile_tv_manage`, `nexo_profile_points_total`, `nexo_smart_analytics_batch`, `nexo_v25_chat_action`, `nexo_v25_chat_feed`, `player_tv_chat_join`, `player_tv_chat_leave`
- **Realtime:** `music_likes`, `nexo_listener_nudges`, `player_chat_messages`, `user_settings`
- **Auth:** `getSession`, `getUser`, `onAuthStateChange`, `signInAnonymously`, `signInWithOAuth`, `signOut`, `updateUser`

### Gateway

- **Tabelas já importadas pelo HMD:** —
- **Tabelas sem equivalente local:** —
- **Buckets:** —
- **Edge functions:** `vmix-bridge-connect`
- **RPC:** —
- **Realtime:** —
- **Auth:** —

### Edge functions

- **Tabelas já importadas pelo HMD:** `agenda_eventos`, `apresentadores`, `batalhas_agendadas`, `blitz_promocionais`, `cenario_estudio_grupos`, `cenario_estudio_tvs`, `cenario_estudio_web`, `empresa_config`, `enquetes_agendadas`, `logos_patrocinadores`, `player_ads_campaigns`, `programas`, `promocoes`, `quiz_agendados`, `roteiros`, `testemunhais`, `user_settings`
- **Tabelas sem equivalente local:** `audience_collector_settings`, `audiencia_amostras`, `audiencia_historico`, `broadcast_aseguir_pulses`, `client_modules`, `client_trash`, `comercial_preroll`, `curiosidades_musicais`, `custom_news_sites`, `custom_vmix_buttons`, `google_calendar_oauth_states`, `google_calendar_tokens`, `hm_social_connections`, `hm_social_jobs`, `hm_social_live_rules`, `hm_social_oauth_states`, `hm_social_worker_auth`, `infomusic`, `infomusic_excecoes`, `link_bio_ad_visits`, `link_bio_ads`, `link_bio_pages`, `music_curiosity_catalog`, `music_likes_youtube_cache`, `musicas_tocadas`, `news_cache`, `nexo_tv_devices`, `noticias`, `ouvintes`, `player_heartbeats`, `preset_commands`, `profiles`, `programa_automacoes`, `shopping_products`, `site_banners`, `site_config`, `site_deploy_config`, `site_deploy_history`, `site_noticias`, `sorteio_premios`, `sorteio_sorteios`, `streaming_channels`, `sub_users`, `transcricoes_streaming`, `tv_device_sessions`, `tv_pairing_codes`, `tv_pairing_events`, `user_roles`, `vmix_bridge_devices`, `vmix_bridge_jobs`, `vmix_bridge_pairings`, `vmix_connections`, `wa_broadcasts`, `wa_config`, `wa_contacts`, `wa_messages`, `wa_private_credentials`
- **Buckets:** `comercial`, `empresa-assets`, `entregas`, `hm-social-media`, `xml-files`
- **Edge functions:** `generate-automated-roteiro`, `google-calendar-callback`, `public-player-data`
- **RPC:** `current_parent_user_id`, `current_tenant_user_id`, `exec_sql`, `get_music_history_light`, `has_role`, `link_bio_ad_track`, `nexo_enroll_player_listener`, `nexo_reserve_tv_session`, `nexo_revoke_tv_session`, `nexo_youtube_cache_lookup`, `show_rls_policies`
- **Realtime:** —
- **Auth:** `admin`, `getClaims`, `getUser`, `signOut`, `user`, `verifyOtp`

### Equivalentes locais existentes

- **Tabelas remotas copiadas pelo importador** (`infra/offline-first/api/activation-cloud.mjs`, 21): `agenda_eventos`, `agenda_participantes`, `apresentadores`, `batalhas_agendadas`, `blitz_promocionais`, `blitz_promocionais_historico`, `cenario_estudio_grupos`, `cenario_estudio_tvs`, `cenario_estudio_web`, `empresa_config`, `enquetes_agendadas`, `housemix_station_primary`, `logos_patrocinadores`, `player_ads_campaigns`, `player_ads_events`, `programas`, `promocoes`, `quiz_agendados`, `roteiros`, `testemunhais`, `user_settings`
- **Tabelas do PostgreSQL local** (schema 001–032 nesta base, 50): `device_enrollment_tokens`, `housemix_access_log`, `housemix_access_policy`, `housemix_ads_report_events`, `housemix_ads_report_sources`, `housemix_commercial_checkpoints`, `housemix_commercial_imports`, `housemix_commercial_records`, `housemix_commercial_revisions`, `housemix_commercial_sources`, `housemix_google_calendar_links`, `housemix_imported_presenters`, `housemix_imported_program_sources`, `housemix_interaction_activities`, `housemix_interaction_changes`, `housemix_interaction_chat`, `housemix_interaction_votes`, `housemix_listener_credentials`, `housemix_listener_votes`, `housemix_local_authority`, `housemix_local_music_blocked`, `housemix_local_music_blocked_edits`, `housemix_local_music_catalog_edits`, `housemix_local_music_checkpoints`, `housemix_local_music_curiosities`, `housemix_local_music_events`, `housemix_local_music_legacy_plays`, `housemix_local_music_plays`, `housemix_local_music_state`, `housemix_local_programs`, `housemix_local_script_checkpoints`, `housemix_local_script_revisions`, `housemix_local_script_sources`, `housemix_local_scripts`, `housemix_music_imports`, `housemix_music_source_rows`, `housemix_program_checkpoints`, `housemix_program_events`, `housemix_reserve_program_events`, `housemix_reserve_program_provenance`, `housemix_station_imports`, `housemix_station_media`, `local_audit_events`, `local_devices`, `local_operator_accounts`, `local_operator_sessions`, `sync_checkpoints`, `sync_outbox`, `tenant_memberships`, `tenants`
- **Prefixos de rota da API local:** `/v1/backups`, `/v1/devices`, `/v1/gateway`, `/v1/interactivity`, `/v1/listeners`, `/v1/me`, `/v1/operators`, `/v1/public-local-ads`, `/v1/sync`


Fora desta base, nas PRs empilhadas #390 e #391: a migration `033_authority_takeover.sql` (assunção do B), a `034_authority_row_journal.sql` (diário de linhas e retorno do A) e as rotas `/v1/authority/*` e `/v1/takeover/*`.

## Ordem de migração proposta

Cada etapa só começa quando a anterior cumpre o critério de saída. Nenhuma etapa apaga dados do Supabase, e o Supabase continua ativo como leitura de contingência até o corte da emissora. Toda tabela local nova entra por migration aditiva versionada.

1. **Medição de base, sem desligar nada.**
   - Ação: contar requisições e bytes por módulo e origem durante 7 dias numa emissora piloto, com agregação local.
   - Saída: números registrados em `NEXO_CONTINUIDADE.md`, para comparar com as etapas seguintes.
2. **HMD Desktop: domínios já importados.**
   - Escopo: programas, roteiros, apresentadores, comerciais, agenda, cenários, promoções e `user_settings`, que passam a ser lidos e escritos pela API local na LAN.
   - Saída, no piloto de 7 dias:
     - zero leituras dessas 18 tabelas no Supabase pelo HMD;
     - `frozenDigest` estável;
     - A→B→A sem divergência pendente.
3. **HMD Desktop: o que ainda é só remoto.**
   - Tabelas: `teleprompters`, `custom_vmix_buttons`, `broadcast_assuntos` e `broadcast_aseguir_pulses`, `news_cache`, `custom_news_sites`, `streaming_channels`, `infomusic_excecoes`, `prompt_templates`, `audiencia_historico`, `housemix_sync_revisions`.
   - Ação: novas tabelas locais aditivas, mais importação e diário (034).
   - Edge functions de saída XML (`serve-xml-*`, `serve-json-broadcast`, `roteiro-xml`): passam a ser geradores locais.
   - Funções que dependem de internet (`fetch-weather`, `fetch-rss*`, `fetch-stocks`, `fetch-traffic`, `fetch-artist-image`): ficam remotas, com o último valor válido em cache local.
   - Saída: o HMD opera um dia inteiro offline com XML, teleprompter e vMix funcionais e sem tempestade de retentativas ao reconectar.
4. **Locutor.**
   - Escopo: é um subconjunto do HMD (11 tabelas já importadas, mais 9 remotas). Passa a consumir a API local da emissora.
   - Saída: Locutor operando na LAN sem Supabase, com Realtime substituído pelo canal local da emissora (o Realtime remoto continua nas operações ao vivo).
5. **Identidade, pareamento e papéis.**
   - Hoje: `profiles`, `sub_users`, `user_roles` e as RPC `housemix_register_station_device`, `housemix_select_station_primary` e `housemix_rename_station_device`.
   - Destino: contas e sessões locais (032), `local_devices` e o diário de acesso assinado já existentes.
   - O Supabase Auth continua no HMO.
   - Saída: login, pareamento e revogação na emissora sem internet; licença e diário conferidos em A, B e C.
6. **Storage.**
   - Buckets: `programas`, `empresa-assets`, `comercial` e `xml-files` vão para `housemix_station_media` e para o acervo local.
   - Pré-requisito: resolver as 89 referências históricas sem origem comprovada (`docs/INTERATIVA_ACERVO_20261218.md`), sem substituir mídias por semelhança de nome.
   - Saída: todos os objetos conferidos por SHA-256 e zero leituras de Storage pelo HMD no piloto.
7. **Players (Web, Fire TV, Mobile).**
   - São públicos e dependem da internet: RPC `nexo_v24_*` e `nexo_v25_*` (chat, ranking, top 10), `tv-pair-*`, `player-heartbeat`, `public-*` e perfis de ouvintes.
   - Destino: o Gateway (`/v1/gateway`, `/v1/listeners`, `/v1/interactivity`, `/v1/public-local-ads`), servindo a borda pública a partir da emissora ou da central.
   - Preservar Smart Sync, Smart Buffer, Ads Cache, Pre-Roll e pareamento.
   - Saída:
     - teste em aparelho real (Fire TV e celular), nunca só pelo build;
     - latência dos eventos medida antes e depois;
     - tratamento de 402 e 429 sem tempestade.
8. **HMO web e Edge functions administrativas.**
   - Escopo: WhatsApp, cobrança, sites e deploy, redes sociais, Google Calendar, sorteios e audiência, com 58 tabelas só remotas no HMO e 57 nas funções.
   - Decisão de arquitetura necessária: hospedagem central própria ou permanência no Supabase. Cada integração externa tem segredos e webhooks próprios.
   - Saída: decisão aprovada por você e um plano de migração por integração.
9. **Corte por emissora.**
   - Condição: só com as etapas 2 a 7 aprovadas naquela emissora.
   - Durante a janela combinada, o Supabase fica em leitura para aquela emissora, e os dados permanecem intactos.
   - Saída: zero requisições da emissora ao Supabase durante 14 dias, sem perda de função. O desligamento precisa da sua autorização explícita.
