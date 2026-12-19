# Interativa FM • conferência de 18/12/2026

Leitura da origem em produção sem alteração. As 89 tabelas abaixo somam 15.712 linhas no escopo consultado. As contagens não representam uma fotografia transacional única nem comprovam equivalência com o LIVE2. Consultas relacionadas identificaram um subusuário, 29 pareamentos TV e sete visitas. Não somar esses resultados à tabela sem verificar sobreposição.

## Arquivos

A listagem do Storage por proprietário ou prefixo identificou 69 objetos comerciais, 80 de empresa e dois XMLs. Foram lidos 151 objetos públicos com HTTP 200 e tamanho correspondente, totalizando 106.820.583 bytes. SHA-256 calculado sobre o conteúdo recebido, com 133 hashes distintos e 18 ocorrências adicionais. Preservar todas as chaves mesmo com conteúdo repetido.

A varredura de referências encontrou 89 caminhos únicos em um host anterior, 88 de logos e um de configuração. O DNS falhou nas duas tentativas iniciais e a leitura do host foi interrompida. Sete caminhos estavam vinculados a logos ativos. O cruzamento local encontrou candidatos por caminho ou arquivo para 32 referências, cinco entre as ativas. Nenhum desses candidatos coincidiu por SHA-256 com o conjunto atual de 151 objetos. Outras 29 referências tiveram candidatos apenas pelo nome comercial. Os índices TAR consultados não forneceram correspondências pelo nome de arquivo.

O conteúdo original desses 89 caminhos continua sem confirmação. Ausência de ETag, DNS, nome ou hash coincidente com outro conjunto não demonstra perda. Comparar os originais recuperados ou um manifesto confiável com os bytes locais, validar o vínculo por registro e preservar versões divergentes. Não aprovar o Plano A com base nessas contagens.

## Inventário por tabela

| Tabela | Linhas |
|---|---:|
| agenda_eventos | 2 |
| agenda_participantes | 0 |
| apresentadores | 17 |
| audiencia_amostras | 965 |
| audiencia_historico | 166 |
| batalhas_agendadas | 2 |
| blitz_promocionais | 0 |
| blitz_promocionais_historico | 0 |
| broadcast_aseguir_pulses | 0 |
| broadcast_assuntos | 0 |
| cenario_estudio_grupos | 23 |
| cenario_estudio_tvs | 18 |
| cenario_estudio_web | 1 |
| client_actions_history | 0 |
| client_modules | 7 |
| client_trash | 0 |
| comercial_preroll | 0 |
| comercial_propostas | 0 |
| custom_enquete_categories | 0 |
| custom_news_sites | 2 |
| custom_quiz_categories | 0 |
| custom_vmix_buttons | 9 |
| empresa_config | 1 |
| enquetes_agendadas | 3 |
| escalada_news | 0 |
| google_calendar_oauth_states | 0 |
| google_calendar_tokens | 1 |
| hm_social_connections | 0 |
| hm_social_jobs | 0 |
| hm_social_live_rules | 0 |
| hm_social_oauth_states | 0 |
| housemix_station_devices | 3 |
| housemix_station_primary | 1 |
| housemix_sync_revisions | 4 |
| infomusic | 0 |
| infomusic_excecoes | 5 |
| link_bio_ads | 6 |
| link_bio_pages | 1 |
| logos_patrocinadores | 143 |
| music_likes | 1 |
| music_likes_youtube_cache | 0 |
| musicas_tocadas | 14233 |
| news_cache | 0 |
| nexo_listener_nudges | 0 |
| nexo_listener_point_events | 1 |
| nexo_smart_events | 0 |
| nexo_tv_devices | 0 |
| nexo_tv_saved_products | 0 |
| ouvintes | 0 |
| player_ads_campaigns | 3 |
| player_listener_friendships | 0 |
| player_listener_profiles | 1 |
| preset_commands | 1 |
| profiles | 1 |
| programa_automacoes | 0 |
| programas | 31 |
| promocoes | 0 |
| prompt_templates | 0 |
| quiz_agendados | 0 |
| roteiros | 1 |
| selected_cotacoes | 0 |
| selected_news | 0 |
| shopping_products | 0 |
| site_banners | 0 |
| site_categorias | 0 |
| site_config | 1 |
| site_deploy_config | 0 |
| site_deploy_history | 0 |
| site_noticias | 0 |
| sorteio_premio_programas | 0 |
| sorteio_premios | 0 |
| sorteio_sorteios | 0 |
| streaming_channels | 2 |
| teleprompters | 0 |
| testemunhais | 0 |
| transcricoes_streaming | 0 |
| user_roles | 1 |
| user_settings | 1 |
| vmix_button_interactions | 0 |
| vmix_connections | 1 |
| vmix_switcher_categorias | 0 |
| wa_broadcasts | 0 |
| wa_config | 0 |
| wa_contacts | 0 |
| wa_flows | 0 |
| wa_messages | 0 |
| wa_private_credentials | 0 |
| watch_history | 50 |
| xml_upload_history | 3 |


## Revisão adicional de candidatos locais

scripts/audit-legacy-logo-candidates.mjs recalculou SHA-256 para os candidatos por nome comercial em public/storage/comercial/logos. A conferência usa o índice local de nomes apenas para localizar o arquivo. A identidade do conteúdo é aferida separadamente por SHA-256.

Das 89 referências, 61 possuem pelo menos um arquivo candidato, incluindo seis das sete referências ativas. Uma das 61 tem mais de um conteúdo possível. Nenhum dos hashes candidatos coincidiu com os 151 objetos públicos conferidos. Restam 28 referências sem candidato local, uma delas ativa. As 89 precisam de comparação com os arquivos de origem ou manifesto de hashes confiável. Nenhum vínculo foi reescrito.

## Histórico Git e origem anterior

A segunda consulta ao host antigo continuou retornando ENOTFOUND. O inventário de 102.886 entradas do histórico Git encontrou 20 nomes correspondentes, 17 com o sufixo exato do caminho. Os 20 conteúdos foram lidos do Git e comparados por SHA-256. Todos já estavam entre os candidatos locais. Não houve nova prova de identidade dos originais. O relatório privado de hashes está em tmp/it-history-105.json. Os 89 vínculos permanecem protegidos contra substituição automática.
