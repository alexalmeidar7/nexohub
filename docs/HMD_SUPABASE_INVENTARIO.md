# Inventário do Supabase no HMD (frontend `src/`)

Gerado por `node scripts/inventory-hmd-supabase.mjs`. Contagem estática de ocorrências no código, sem testes e sem `types.ts`; não mede chamadas em execução. O módulo é deduzido pelo caminho do arquivo.

| Módulo | Arquivos | from | rpc | storage | auth | realtime | functions |
|---|---:|---:|---:|---:|---:|---:|---:|
| Música no ar | 10 | 56 | 0 | 4 | 4 | 25 | 11 |
| Roteiro | 4 | 23 | 0 | 6 | 0 | 0 | 7 |
| Agenda | 3 | 28 | 0 | 0 | 0 | 0 | 5 |
| Sorteios | 1 | 29 | 1 | 5 | 0 | 3 | 0 |
| Blitz | 3 | 27 | 0 | 0 | 1 | 3 | 1 |
| Enquetes | 1 | 5 | 0 | 0 | 0 | 0 | 1 |
| Batalhas | 2 | 2 | 0 | 0 | 0 | 0 | 1 |
| Quiz | 1 | 3 | 0 | 0 | 0 | 0 | 1 |
| Promoções | 5 | 25 | 1 | 4 | 1 | 15 | 8 |
| Testemunhais | 1 | 5 | 0 | 0 | 0 | 0 | 1 |
| Logos/patrocinadores | 3 | 16 | 1 | 4 | 2 | 0 | 4 |
| Comercial/ADS | 5 | 42 | 0 | 8 | 0 | 0 | 0 |
| Redes sociais | 4 | 5 | 6 | 1 | 2 | 0 | 4 |
| Site/Link Bio | 11 | 33 | 0 | 3 | 0 | 0 | 9 |
| vMix | 16 | 68 | 2 | 2 | 1 | 37 | 31 |
| Player/chat/audiência | 55 | 126 | 17 | 0 | 38 | 39 | 68 |
| Relatórios | 4 | 14 | 1 | 0 | 0 | 5 | 0 |
| Programas/apresentadores | 9 | 56 | 0 | 8 | 7 | 8 | 9 |
| Configurações | 4 | 22 | 0 | 8 | 1 | 0 | 1 |
| Login/sessão (parte 2) | 6 | 14 | 7 | 0 | 18 | 4 | 5 |
| Outros/compartilhado | 68 | 249 | 4 | 32 | 13 | 76 | 43 |
| **Total** | 216 | 848 | 40 | 85 | 88 | 215 | 210 |

## Música no ar

- **Tabelas:** `batalhas_agendadas`, `empresa_config`, `infomusic`, `infomusic_excecoes`, `logos_patrocinadores`, `music_curiosity_catalog`, `music_likes`, `musicas_tocadas`, `profiles`, `programas`, `user_settings`, `xml_upload_history`
- **Buckets:** `xml-files`
- **Edge Functions:** `fetch-rss`, `get-music-curiosity`, `public-player-data`, `serve-xml-batalha`
- **Auth:** `getSession`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/InfoMusicSection.tsx` | 29 |
| `src/components/MusicaNoAr.tsx` | 25 |
| `src/components/AdminInfoMusicPage.tsx` | 11 |
| `src/components/BatalhaMusicalPage.tsx` | 8 |
| `src/hooks/useGlobalMusicSync.ts` | 8 |
| `src/components/player/tv/tvNowPlaying.ts` | 5 |
| `src/lib/musicExceptions.ts` | 5 |
| `src/components/MusicasCurtidasPage.tsx` | 3 |
| `src/components/player/tv/OttMusicHistory.tsx` | 3 |
| `src/lib/musicRealtimeBroadcast.ts` | 3 |

## Roteiro

- **Tabelas:** `agenda_eventos`, `programas`, `roteiros`, `sub_users`, `teleprompters`
- **Buckets:** `empresa-assets`
- **Edge Functions:** `fetch-rss`, `format-whatsapp`, `roteiro-image`, `roteiro-smart-png`, `roteiro-xml`, `serve-xml-roteiro-estudio`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/RoteiroPrograma.tsx` | 26 |
| `src/components/TeleprompterPage.tsx` | 5 |
| `src/lib/roteiroPng.ts` | 4 |
| `src/components/AgendarRoteiroPopup.tsx` | 1 |

## Agenda

- **Tabelas:** `agenda_eventos`, `agenda_participantes`, `apresentadores`, `empresa_config`, `logos_patrocinadores`, `profiles`, `programas`, `roteiros`
- **Edge Functions:** `google-calendar-auth`, `google-calendar-disconnect`, `google-calendar-events`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/AgendaPage.tsx` | 28 |
| `src/components/GoogleCalendarSync.tsx` | 3 |
| `src/components/agenda/useGoogleWeekEvents.tsx` | 2 |

## Sorteios

- **Tabelas:** `apresentadores`, `comercial`, `entregas`, `ouvintes`, `programas`, `sorteio_premio_programas`, `sorteio_premios`, `sorteio_sorteios`
- **RPC:** `expire_overdue_sorteios`
- **Buckets:** `comercial`, `entregas`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/SorteiosPage.tsx` | 38 |

## Blitz

- **Tabelas:** `agenda_eventos`, `agenda_participantes`, `blitz_promocionais`, `blitz_promocionais_historico`, `logos_patrocinadores`
- **Edge Functions:** `public-blitz-data`
- **Auth:** `getUser`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/BlitzPage.tsx` | 23 |
| `src/components/BlitzLocutorPopup.tsx` | 7 |
| `src/lib/blitzHistorico.ts` | 2 |

## Enquetes

- **Tabelas:** `enquetes_agendadas`
- **Edge Functions:** `serve-xml-enquete`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/EnquetePage.tsx` | 6 |

## Batalhas

- **Tabelas:** `batalhas_agendadas`
- **Edge Functions:** `serve-xml-batalha`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/player/tv/OttBattle.tsx` | 2 |
| `src/components/batalha/BatalhaScheduleTable.tsx` | 1 |

## Quiz

- **Tabelas:** `quiz_agendados`
- **Edge Functions:** `serve-xml-quiz`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/QuizPage.tsx` | 4 |

## Promoções

- **Tabelas:** `apresentadores`, `audiencia_historico`, `comercial`, `custom_vmix_buttons`, `empresa_config`, `logos_patrocinadores`, `player_chat_messages`, `player_listener_profiles`, `profiles`, `programas`, `promocoes`, `testemunhais`, `user_settings`
- **RPC:** `nexo_mobile_promotion_list`
- **Buckets:** `comercial`, `empresa-assets`
- **Edge Functions:** `count-stream-listeners`, `count-video-viewers`, `fetch-weather`, `public-blitz-data`, `public-promo-data`
- **Auth:** `getUser`

| Arquivo | Ocorrências |
|---|---:|
| `src/pages/Promocoes.tsx` | 28 |
| `src/components/PromocoesPage.tsx` | 10 |
| `src/components/ConfigTelaPromoPage.tsx` | 7 |
| `src/components/promo/PromoInfoBoxes.tsx` | 7 |
| `src/components/promo/LocutorInteractivity.tsx` | 2 |

## Testemunhais

- **Tabelas:** `programas`, `testemunhais`
- **Edge Functions:** `public-promo-data`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/TestemunhaisPage.tsx` | 6 |

## Logos/patrocinadores

- **Tabelas:** `comercial`, `logos_patrocinadores`, `programas`, `sub_users`
- **RPC:** `cleanup_comercial`
- **Buckets:** `comercial`, `empresa-assets`
- **Edge Functions:** `public-cenario-data`, `serve-xml-logos`, `transform-logo`
- **Auth:** `getSession`, `refreshSession`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/LogosPatrocinadoresPage.tsx` | 24 |
| `src/components/player/tv/OttProgramSponsors.tsx` | 2 |
| `src/services/logoTransformService.ts` | 1 |

## Comercial/ADS

- **Tabelas:** `blitz_promocionais`, `comercial`, `empresa_config`, `link_bio_ads`, `logos_patrocinadores`, `player_ads_campaigns`, `player_ads_events`, `programas`, `site_banners`, `wa_broadcasts`
- **Buckets:** `comercial`, `empresa-assets`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/PlayerAdsPage.tsx` | 12 |
| `src/components/ClientesPage.tsx` | 11 |
| `src/components/linkbio/LinkBioAds.tsx` | 10 |
| `src/components/AdsSitePage.tsx` | 9 |
| `src/components/AdsChatbotPage.tsx` | 8 |

## Redes sociais

- **Tabelas:** `apresentadores`, `player_listener_friendships`, `player_listener_profiles`
- **RPC:** `nexo_v24_top10_list`, `nexo_v24_top10_mutate`, `nexo_v25_listener_ranking`, `nexo_v25_ranking_hidden`, `nexo_v25_ranking_privacy`
- **Buckets:** `hm-social-media`
- **Edge Functions:** `format-whatsapp`, `public-promo-data`, `send-whatsapp`, `social-integrations`
- **Auth:** `getUser`, `updateUser`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/player/tv/R30Social.tsx` | 9 |
| `src/components/WhatsAppSendDialog.tsx` | 4 |
| `src/components/player/tv/PairSocialVisual.tsx` | 3 |
| `src/components/SocialMediaPage.tsx` | 2 |

## Site/Link Bio

- **Tabelas:** `empresa_config`, `link_bio_pages`, `logos_patrocinadores`, `programas`, `promocoes`, `roteiros`, `site_banners`, `site_categorias`, `site_config`, `site_deploy_config`, `site_deploy_history`, `site_noticias`
- **Buckets:** `empresa-assets`
- **Edge Functions:** `fetch-rss`, `fetch-rss-titles`, `fetch-stocks`, `fetch-weather`, `public-player-data`, `site-publish`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/site/SiteMockup.tsx` | 7 |
| `src/components/LinkBioPage.tsx` | 6 |
| `src/components/site/SiteBannersManager.tsx` | 6 |
| `src/components/site/SiteDeployPanel.tsx` | 5 |
| `src/components/site/SitePage.tsx` | 5 |
| `src/components/site/SiteNoticiasManager.tsx` | 4 |
| `src/hooks/useSiteConfig.ts` | 4 |
| `src/components/site/SiteCategoriasManager.tsx` | 3 |
| `src/lib/rssService.ts` | 2 |
| `src/pages/LinkBioPublic.tsx` | 2 |
| `src/components/linkbio/LinkBioVisual.tsx` | 1 |

## vMix

- **Tabelas:** `agenda_eventos`, `apresentadores`, `cenario_estudio_grupos`, `cenario_estudio_tvs`, `cenario_estudio_web`, `custom_vmix_buttons`, `enquetes_agendadas`, `logos_patrocinadores`, `preset_commands`, `profiles`, `programas`, `user_settings`, `vmix_button_interactions`, `vmix_connections`, `vmix_switcher_categorias`
- **RPC:** `get_public_broadcast_assuntos`
- **Buckets:** `empresa-assets`
- **Edge Functions:** `execute-vmix-commands`, `fetch-artist-image`, `fetch-stocks`, `fetch-traffic`, `fetch-weather`, `public-cenario-data`, `vmix-bridge-pairing`, `vmix-bridge-status`, `vmix-preview-ice`, `vmix-proxy`
- **Auth:** `signInWithPassword`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/VmixPage.tsx` | 30 |
| `src/pages/CenarioTela.tsx` | 26 |
| `src/pages/CenarioTelaFull.tsx` | 26 |
| `src/components/CenarioInterativoPage.tsx` | 24 |
| `src/components/CenariosEstudioPage.tsx` | 7 |
| `src/components/CenariosEstudioWebPage.tsx` | 5 |
| `src/components/CustomVmixButtonEditor.tsx` | 5 |
| `src/components/vmix/VmixCategories.tsx` | 4 |
| `src/pages/VmixAssunto.tsx` | 3 |
| `src/pages/VmixControl.tsx` | 3 |
| `src/components/CenarioOnAirBadge.tsx` | 2 |
| `src/lib/vmixRemoteRooms.ts` | 2 |
| `src/components/DesktopVmixHost.tsx` | 1 |
| `src/components/vmix/StudioPreview.tsx` | 1 |
| `src/lib/vmixInteractionAudit.ts` | 1 |
| `src/pages/CenarioEstudioWebTela.tsx` | 1 |

## Player/chat/audiência

- **Tabelas:** `apresentadores`, `audiencia_historico`, `comercial_preroll`, `empresa_config`, `enquetes_agendadas`, `music_likes`, `music_likes_youtube_cache`, `musicas_tocadas`, `nexo_listener_nudges`, `ouvintes`, `player_chat_messages`, `player_listener_friendships`, `player_listener_profiles`, `profiles`, `programas`, `shopping_products`, `streaming_channels`, `tv_pairing_events`, `user_settings`, `wa_broadcasts`, `wa_contacts`, `wa_flows`, `wa_messages`, `watch_history`, `xml_upload_history`
- **RPC:** `get_player_music_like_points`, `get_player_poll_results`, `get_player_poll_vote`, `is_ouvinte_banido`, `nexo_profile_history_reward`, `nexo_profile_points_total`, `nexo_save_tv_product`, `nexo_v25_chat_action`, `nexo_v25_chat_feed`, `player_tv_chat_is_active`, `player_tv_chat_join`, `player_tv_chat_leave`, `submit_player_poll_vote`
- **Edge Functions:** `check-listener-registration`, `count-stream-listeners`, `count-video-viewers`, `fetch-artist-image`, `fetch-lyrics`, `fetch-rss`, `fetch-social-followers`, `fetch-weather`, `nexo-tv-device`, `player-heartbeat`, `probe-stream-xpath`, `public-enquete-ativa`, `public-music-history`, `public-player-ads`, `public-player-data`, `shorten-url`, `sync-listener-points`, `tv-pair-create`, `tv-pair-redeem`, `tv-pair-status`, `tv-pair-track`, `whatsapp-broadcast`, `whatsapp-connect`, `whatsapp-send`, `youtube-playlist`, `youtube-search`
- **Auth:** `exchangeCodeForSession`, `getSession`, `getUser`, `initialize`, `onAuthStateChange`, `setSession`, `signInAnonymously`, `signInWithOAuth`, `signOut`, `verifyOtp`

| Arquivo | Ocorrências |
|---|---:|
| `src/pages/Player.tsx` | 30 |
| `src/components/ChatbotHome.tsx` | 20 |
| `src/components/player/tv/PairOfficialChat.tsx` | 18 |
| `src/pages/player/PlayerHome.tsx` | 17 |
| `src/components/AudienceWidget.tsx` | 16 |
| `src/components/player/tv/TvChatPhone.tsx` | 14 |
| `src/components/player/tv/WebLiveChat.tsx` | 9 |
| `src/components/PlayerChat.tsx` | 9 |
| `src/pages/player/AudioPlayerScreen.tsx` | 9 |
| `src/components/OuvintesPage.tsx` | 8 |
| `src/components/player/tv/NexoTvHistoryCarousel.tsx` | 8 |
| `src/components/player/tv/OttInteractivity.tsx` | 6 |
| `src/components/player/tv/OttTvChat.tsx` | 6 |
| `src/components/player/tv/TvProfilePhone.tsx` | 6 |
| `src/components/player/WatchProfilePopup.tsx` | 6 |
| `src/components/player/tv/OttMyRadio.tsx` | 5 |
| `src/hooks/usePlayerColors.ts` | 5 |
| `src/lib/ouvintesUpsert.ts` | 5 |
| `src/pages/player/PlayerHub.tsx` | 5 |
| `src/pages/player/PlayerTvWelcome.tsx` | 5 |
| `src/components/player/Top10DetailInline.tsx` | 4 |
| `src/components/player/tv/OttNativeRewards.tsx` | 4 |
| `src/components/player/tv/PairRegistration.tsx` | 4 |
| `src/components/RealPlayerPreview.tsx` | 4 |
| `src/lib/playerGoogleLogin.ts` | 4 |
| `src/lib/playerListenerProfile.ts` | 4 |
| `src/lib/tvPairingSync.ts` | 4 |
| `src/pages/player/WelcomeScreen.tsx` | 4 |
| `src/components/player/tv/NexoTvHistoryPanel.tsx` | 3 |
| `src/components/player/TvDeviceGuard.tsx` | 3 |
| `src/components/player/TvListenerEnrollment.tsx` | 3 |
| `src/hooks/usePlayerAuth.ts` | 3 |
| `src/lib/nexoTvPairClient.ts` | 3 |
| `src/pages/player/PlayerCatalog.tsx` | 3 |
| `src/components/player/CatalogDetailInline.tsx` | 2 |
| `src/components/player/PlayerClockWeather.tsx` | 2 |
| `src/components/player/tv/ChatOAuthLanding.tsx` | 2 |
| `src/components/player/tv/NexoTvClimateHeader.tsx` | 2 |
| `src/components/player/tv/OttProfiles.tsx` | 2 |
| `src/components/player/tv/R30Home.tsx` | 2 |
| `src/components/player/tv/TvCommercialPlayback.tsx` | 2 |
| `src/lib/nexoTvDevice.ts` | 2 |
| `src/lib/playerSignOut.ts` | 2 |
| `src/pages/IntercomListener.tsx` | 2 |
| `src/components/FloatingMiniPlayer.tsx` | 1 |
| `src/components/player/InlineKaraoke.tsx` | 1 |
| `src/components/player/ProfileDialog.tsx` | 1 |
| `src/components/player/tv/NexoTvWeatherPanel.tsx` | 1 |
| `src/components/player/tv/OttCommercialHomeBanner.tsx` | 1 |
| `src/components/player/tv/OttWeatherForecast.tsx` | 1 |
| `src/components/player/tv/r30Media.ts` | 1 |
| `src/components/PlayerDominantColorField.tsx` | 1 |
| `src/components/PlayerLayoutCustomizer.tsx` | 1 |
| `src/hooks/usePlayerHeartbeat.ts` | 1 |
| `src/pages/TvPairingEventsPage.tsx` | 1 |

## Relatórios

- **Tabelas:** `audiencia_amostras`, `audiencia_historico`, `blitz_promocionais`, `housemix_interaction_history`, `logos_patrocinadores`, `programas`, `promocoes`, `sorteio_premios`, `sorteio_sorteios`, `sub_users`, `vmix_button_interactions`
- **RPC:** `nexo_smart_analytics_report`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/RelatoriosPage.tsx` | 16 |
| `src/components/LikedSongsReport.tsx` | 2 |
| `src/components/InteractionVotesReport.tsx` | 1 |
| `src/components/SmartBreakReport.tsx` | 1 |

## Programas/apresentadores

- **Tabelas:** `agenda_eventos`, `apresentadores`, `broadcast_assuntos`, `empresa_config`, `programa_automacoes`, `programas`, `prompt_templates`, `roteiros`
- **Buckets:** `empresa-assets`
- **Edge Functions:** `fetch-rss`, `fetch-weather`, `generate-automated-roteiro`, `roteiro-xml`
- **Auth:** `getSession`, `getUser`, `onAuthStateChange`, `refreshSession`, `setSession`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/ProgramaExpressInline.tsx` | 33 |
| `src/components/ApresentadorForm.tsx` | 11 |
| `src/components/ProgramaExpressPopup.tsx` | 10 |
| `src/components/ProgramaForm.tsx` | 9 |
| `src/components/AutomacaoProgramaSection.tsx` | 6 |
| `src/components/HomeOnAirLocutor.tsx` | 6 |
| `src/components/FloatingOnAirPresenter.tsx` | 5 |
| `src/components/broadcast/ProgramaAssuntosPanel.tsx` | 4 |
| `src/locutor-entry.tsx` | 4 |

## Configurações

- **Tabelas:** `comercial`, `empresa_config`, `profiles`, `programas`, `streaming_channels`, `user_settings`
- **Buckets:** `comercial`, `empresa-assets`
- **Edge Functions:** `serve-xml-cenarios-estudio`
- **Auth:** `updateUser`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/ConfiguracoesPage.tsx` | 26 |
| `src/lib/userSettings.ts` | 3 |
| `src/lib/empresaConfigService.ts` | 2 |
| `src/components/XmlsConfigSection.tsx` | 1 |

## Login/sessão (parte 2)

- **Tabelas:** `empresa_config`, `music_likes`, `nexo_tv_saved_products`, `player_listener_profiles`, `site_categorias`, `site_noticias`, `sub_users`, `user_roles`
- **RPC:** `nexo_mobile_promotion_enroll`, `nexo_mobile_promotion_status`, `nexo_mobile_promotions_page`, `nexo_mobile_tv_manage`, `nexo_profile_points_total`
- **Edge Functions:** `public-player-data`, `public-promo-data`, `tv-pair-claim`, `tv-pair-track`
- **Auth:** `getSession`, `getUser`, `onAuthStateChange`, `refreshSession`, `resetPasswordForEmail`, `setSession`, `signInWithOAuth`, `signInWithPassword`, `signOut`

| Arquivo | Ocorrências |
|---|---:|
| `src/pages/PairPage.tsx` | 32 |
| `src/hooks/useAuth.tsx` | 9 |
| `src/components/LoginScreen.tsx` | 2 |
| `src/hooks/useSessionStationAccount.ts` | 2 |
| `src/pages/OAuthPopupCallback.tsx` | 2 |
| `src/components/tp/TpLogin.tsx` | 1 |

## Outros/compartilhado

- **Tabelas:** `admin_messages`, `agenda_eventos`, `apresentadores`, `available_modules`, `batalhas_agendadas`, `broadcast_aseguir_pulses`, `broadcast_assuntos`, `cenario_estudio_grupos`, `cenario_estudio_tvs`, `client_modules`, `comercial`, `comercial_preroll`, `custom_news_sites`, `empresa_config`, `enquetes_agendadas`, `escalada_news`, `housemix_station_devices`, `housemix_station_primary`, `housemix_sync_revisions`, `logos_patrocinadores`, `music_likes`, `musicas_tocadas`, `news_cache`, `planos`, `player_chat_messages`, `preset_commands`, `profiles`, `programas`, `promocoes`, `roteiros`, `selected_cotacoes`, `selected_news`, `shopping`, `shopping_products`, `streaming_channels`, `sub_users`, `teleprompters`, `testemunhais`, `transcricoes_streaming`, `user_settings`, `video_editor_assets`, `wa_contacts`, `wa_messages`, `watch_history`
- **RPC:** `housemix_register_station_device`, `housemix_rename_station_device`, `housemix_select_station_primary`, `nexo_smart_analytics_batch`
- **Buckets:** `comercial`, `empresa-assets`, `preroll-videos`, `programas`, `shopping`, `xml-files`
- **Edge Functions:** `entrega-premio`, `fetch-artist-image`, `fetch-lyrics`, `fetch-rss`, `fetch-rss-titles`, `fetch-weather`, `improve-text`, `manage-sub-users`, `public-player-data`, `public-promo-data`, `refresh-news-cache`, `send-billing-email`, `serve-json-broadcast`, `serve-xml-batalha`, `serve-xml-broadcast`, `serve-xml-enquete`, `serve-xml-geral`, `serve-xml-logos`, `serve-xml-quiz`, `serve-xml-roteiro-estudio`, `serve-xml-tempo`, `transcribe-stream`, `trigger-broadcast-aseguir`
- **Auth:** `getSession`, `getUser`, `onAuthStateChange`, `signInWithOAuth`, `signOut`, `updateUser`

| Arquivo | Ocorrências |
|---|---:|
| `src/components/BroadcastPage.tsx` | 43 |
| `src/components/Dashboard.tsx` | 33 |
| `src/components/CustomizableDashboard.tsx` | 26 |
| `src/components/NoticiasPanel.tsx` | 21 |
| `src/components/BackupPage.tsx` | 18 |
| `src/components/tp/TpScreen.tsx` | 17 |
| `src/components/SuperAdminHeader.tsx` | 14 |
| `src/components/DesktopLocalMediaSync.tsx` | 13 |
| `src/components/ShoppingPage.tsx` | 12 |
| `src/components/AdminClientsDashboard.tsx` | 11 |
| `src/lib/uploadProgramImage.ts` | 10 |
| `src/components/DesktopLanRoleSection.tsx` | 9 |
| `src/components/NoticiasFontesPopup.tsx` | 9 |
| `src/components/PreRollPage.tsx` | 9 |
| `src/components/tp/TpController.tsx` | 9 |
| `src/components/UpcomingEventsWidget.tsx` | 9 |
| `src/components/HouseMixHeader.tsx` | 8 |
| `src/components/PermissoesSection.tsx` | 8 |
| `src/components/PresetCommandEditor.tsx` | 8 |
| `src/pages/XmlPublicEndpoint.tsx` | 8 |
| `src/components/PacotesPage.tsx` | 7 |
| `src/components/MessageNotification.tsx` | 6 |
| `src/components/TranscricaoStreamingPanel.tsx` | 6 |
| `src/hooks/useDesktopStationRole.ts` | 6 |
| `src/components/AgoraNasRadiosWidget.tsx` | 5 |
| `src/components/FansPage.tsx` | 4 |
| `src/components/OnAirWidget.tsx` | 4 |
| `src/components/PropostasPage.tsx` | 4 |
| `src/components/tp/tp-db.ts` | 4 |
| `src/lib/smartBreakCategoryStore.ts` | 4 |
| `src/pages/GoogleCheckPage.tsx` | 4 |
| `src/utils/uploadProgramImage.ts` | 4 |
| `src/components/CortesVideoPage.tsx` | 3 |
| `src/components/JornalBlockBuilder.tsx` | 3 |
| `src/components/LayoutCustomizer.tsx` | 3 |
| `src/components/PrevisaoTempo.tsx` | 3 |
| `src/components/XmlLinkRow.tsx` | 3 |
| `src/hooks/useProgramGridSync.ts` | 3 |
| `src/lib/desktopLocalOnAir.ts` | 3 |
| `src/lib/financeiroService.ts` | 3 |
| `src/lib/housemixRevisionTransport.ts` | 3 |
| `src/components/AISection.tsx` | 2 |
| `src/components/BotsStatusBox.tsx` | 2 |
| `src/components/IntercomWidget.tsx` | 2 |
| `src/components/tp/TpMenu.tsx` | 2 |
| `src/components/tp/TpMessage.tsx` | 2 |
| `src/components/WeatherWidget.tsx` | 2 |
| `src/hooks/useLayoutColors.ts` | 2 |
| `src/integrations/supabase/client.ts` | 2 |
| `src/lib/smartCartClick.ts` | 2 |
| `src/pages/ResetPassword.tsx` | 2 |
| `src/components/AudioDualCard.tsx` | 1 |
| `src/components/HouseMixAcessoUsuario.tsx` | 1 |
| `src/components/KaraokeOverlay.tsx` | 1 |
| `src/components/SceneLayerCanvas.tsx` | 1 |
| `src/components/ServerClock.tsx` | 1 |
| `src/components/StationActivation.tsx` | 1 |
| `src/components/TopLikedSongs.tsx` | 1 |
| `src/hooks/usePageTitle.ts` | 1 |
| `src/hooks/useUserSlug.ts` | 1 |
| `src/lib/artistImageCache.ts` | 1 |
| `src/lib/boletoPdfService.ts` | 1 |
| `src/lib/ownedRealtimeChannel.ts` | 1 |
| `src/lib/stationDatabaseService.ts` | 1 |
| `src/lib/weatherService.ts` | 1 |
| `src/pages/EntregaPremio.tsx` | 1 |
| `src/pages/Index.tsx` | 1 |
| `src/pages/TelaInterativa.tsx` | 1 |

