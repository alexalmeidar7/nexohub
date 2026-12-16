# Inventário verificável da PR 384

Base Android `e2366456b4bef31e911ac01b8d097dcf1371232f`. Rotas enumeradas por NativeActivity.kt: HOME, AUDIO, VIDEO, SCHEDULE, CATALOG, PROFILE, SEARCH, HISTORY.

A tabela aponta o componente Web a revisar. O vínculo é uma indicação de responsabilidade, sem certificação de equivalência. Os números são contagens de chamadas de posicionamento u.at e transições tween no trecho Kotlin, incluindo ramos condicionais. As linhas correspondem ao objeto Git fixado, não ao diretório Android local.

| Fonte R30 e linha | Componente ou regra | Web | Posições | Transições |
|---|---|---|---:|---:|
| GatewaySchedule.kt L1 | applyGatewaySchedule | [PlayerHub](../src/pages/player/PlayerHub.tsx) [PlayerHome](../src/pages/player/PlayerHome.tsx) | 0 | 0 |
| HouseMixClient.kt L1 | serverNowMs, stationPayload, gatewaySchedule, station, gatewayUrl, nowPlaying, recentMusic, pairingStatus, campaigns, normalize, sponsors, weather, requestWeather, valid, lyrics, geocode, function | [PlayerHub](../src/pages/player/PlayerHub.tsx) [PlayerHome](../src/pages/player/PlayerHome.tsx) [Player](../src/pages/Player.tsx) [AudioPlayerScreen](../src/pages/player/AudioPlayerScreen.tsx) | 0 | 0 |
| HouseMixContracts.kt L1 | fromJson, nonBlankText | [r30Channels](../src/components/player/tv/r30Channels.ts) [PlayerHome](../src/pages/player/PlayerHome.tsx) | 0 | 0 |
| NativeAccountProfiles.kt L64 | NativeAvatarImage | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [OttMyRadio](../src/components/player/tv/OttMyRadio.tsx) [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 0 |
| NativeAccountProfiles.kt L68 | AccountCircle | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [OttMyRadio](../src/components/player/tv/OttMyRadio.tsx) [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 3 |
| NativeAccountProfiles.kt L82 | NativeAuthenticatedProfiles | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [OttMyRadio](../src/components/player/tv/OttMyRadio.tsx) [R30Social](../src/components/player/tv/R30Social.tsx) | 8 | 8 |
| NativeAccountProfiles.kt L209 | NativeMyStation | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [OttMyRadio](../src/components/player/tv/OttMyRadio.tsx) [R30Social](../src/components/player/tv/R30Social.tsx) | 1 | 5 |
| NativeAccountProfiles.kt L308 | NativeLikedSongRow | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [OttMyRadio](../src/components/player/tv/OttMyRadio.tsx) [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 2 |
| NativeAccountProfiles.kt L336 | profileEntrance | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [OttMyRadio](../src/components/player/tv/OttMyRadio.tsx) [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 1 |
| NativeActivity.kt L154 | NativeTv | [PlayerHub](../src/pages/player/PlayerHub.tsx) [Player](../src/pages/Player.tsx) | 0 | 5 |
| NativeAdMetrics.kt L36 | rememberNativeVisualAd | [OttCommercialSlot](../src/components/player/tv/OttCommercialSlot.tsx) [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 0 | 0 |
| NativeAdMetrics.kt L63 | NativePlacedAd | [OttCommercialSlot](../src/components/player/tv/OttCommercialSlot.tsx) [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 0 | 0 |
| NativeCommunity.kt L74 | NativeQr | [OttPair](../src/components/player/tv/OttPair.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [WebLiveChat](../src/components/player/tv/WebLiveChat.tsx) | 0 | 0 |
| NativeCommunity.kt L81 | NativePairPanel | [OttPair](../src/components/player/tv/OttPair.tsx) | 0 | 0 |
| NativeCommunity.kt L107 | NativeLike | [OttPair](../src/components/player/tv/OttPair.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [WebLiveChat](../src/components/player/tv/WebLiveChat.tsx) | 0 | 2 |
| NativeCommunity.kt L147 | NativeCommunity | [OttPair](../src/components/player/tv/OttPair.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [WebLiveChat](../src/components/player/tv/WebLiveChat.tsx) | 0 | 0 |
| NativeCommunity.kt L157 | R20CommunityChat | [OttPair](../src/components/player/tv/OttPair.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [WebLiveChat](../src/components/player/tv/WebLiveChat.tsx) | 0 | 4 |
| NativeCommunity.kt L204 | FlatHeart | [OttPair](../src/components/player/tv/OttPair.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [WebLiveChat](../src/components/player/tv/WebLiveChat.tsx) | 0 | 0 |
| NativeFriends.kt L17 | NativeFriends | [R30Social](../src/components/player/tv/R30Social.tsx) [OttMyRadio](../src/components/player/tv/OttMyRadio.tsx) | 0 | 1 |
| NativeInteractionInvitation.kt L19 | rememberInteractivePrompt | [useR30Motion](../src/components/player/tv/useR30Motion.ts) [OttWatch](../src/components/player/tv/OttWatch.tsx) | 0 | 0 |
| NativeInteractionInvitation.kt L36 | NativeInteractionInvitation | [useR30Motion](../src/components/player/tv/useR30Motion.ts) [OttWatch](../src/components/player/tv/OttWatch.tsx) | 0 | 2 |
| NativeInteractionInvitation.kt L60 | rememberVideoPrompt | [useR30Motion](../src/components/player/tv/useR30Motion.ts) [OttWatch](../src/components/player/tv/OttWatch.tsx) | 0 | 0 |
| NativeLayout.kt L108 | Copy | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L112 | readyVisualUrl | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L125 | PlainVisual | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L132 | Artwork | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L138 | GlassButton | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L158 | Symbol | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L201 | RailItem | [OttHome](../src/components/player/tv/OttHome.tsx) | 0 | 4 |
| NativeLayout.kt L223 | NativeLayout | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 30 | 58 |
| NativeLayout.kt L639 | Badge | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L642 | Clock | [NexoTvClimateHeader](../src/components/player/tv/NexoTvClimateHeader.tsx) | 0 | 0 |
| NativeLayout.kt L660 | Header | [OttHome](../src/components/player/tv/OttHome.tsx) | 6 | 6 |
| NativeLayout.kt L695 | WatchHeader | [OttWatch](../src/components/player/tv/OttWatch.tsx) | 5 | 2 |
| NativeLayout.kt L731 | Schedule | [NexoTvScheduleGridPortraits](../src/components/player/tv/NexoTvScheduleGridPortraits.tsx) | 2 | 2 |
| NativeLayout.kt L835 | NativeProfiles | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [R30Guest](../src/components/player/tv/R30Guest.tsx) | 8 | 2 |
| NativeLayout.kt L896 | ProfileCircle | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [R30Guest](../src/components/player/tv/R30Guest.tsx) | 0 | 0 |
| NativeLayout.kt L909 | AnimatedPresenter | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 10 |
| NativeLayout.kt L919 | ExpandableProgram | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 4 |
| NativeLayout.kt L927 | ReminderButton | [TvProgramReminders](../src/components/player/tv/TvProgramReminders.tsx) | 0 | 0 |
| NativeLayout.kt L938 | NativeSpinner | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 1 |
| NativeLayout.kt L943 | VideoChannelCard | [OttWatch](../src/components/player/tv/OttWatch.tsx) | 0 | 0 |
| NativeLayout.kt L955 | HomeProgramInfo | [R30Home](../src/components/player/tv/R30Home.tsx) | 0 | 4 |
| NativeLayout.kt L971 | HomeBackgroundCountdown | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 1 |
| NativeLayout.kt L979 | loteAudioMotion | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 1 |
| NativeLayout.kt L1019 | nexoBackgroundFrame | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L1071 | nexoCoverGradient | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L1093 | nexoResolvedImage | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 0 |
| NativeLayout.kt L1126 | NexoV7ChannelButton | [OttWatch](../src/components/player/tv/OttWatch.tsx) | 6 | 0 |
| NativeLayout.kt L1157 | NativePauseAds | [OttWatch](../src/components/player/tv/OttWatch.tsx) [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 2 | 4 |
| NativeLayout.kt L1195 | NativeMosaicCardFace | [OttNativeMosaic](../src/components/player/tv/OttNativeMosaic.tsx) | 0 | 1 |
| NativeLayout.kt L1210 | NativePauseCreative | [OttWatch](../src/components/player/tv/OttWatch.tsx) [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 0 | 2 |
| NativeLayout.kt L1251 | NexoPositivaCategoryBadge | [R30Catalog](../src/components/player/tv/R30Catalog.tsx) | 0 | 0 |
| NativeLayout.kt L1252 | NexoPositivaTopSeal | [R30Home](../src/components/player/tv/R30Home.tsx) | 0 | 0 |
| NativeLayout.kt L1309 | NexoV18Card | [R30Catalog](../src/components/player/tv/R30Catalog.tsx) | 0 | 1 |
| NativeLayout.kt L1318 | NexoV18Catalog | [R30Catalog](../src/components/player/tv/R30Catalog.tsx) | 16 | 10 |
| NativeLayout.kt L1518 | NexoV18VodPlayer | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 8 | 8 |
| NativeLayout.kt L1669 | nexoV19PresenterDrift | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 2 |
| NativeLayout.kt L1711 | NexoVodFrameDiagnostics | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 0 | 0 |
| NativeLayout.kt L1729 | NexoPositivaVodBrand | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 2 | 2 |
| NativeLayout.kt L1737 | NexoPositivaTimeline | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 4 | 0 |
| NativeLayout.kt L1754 | V29VodTimeline | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 3 | 0 |
| NativeLayout.kt L1765 | NexoPositivaBetweenClips | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 3 | 1 |
| NativeLayout.kt L1778 | NexoPositivaClipInfo | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 0 | 0 |
| NativeLayout.kt L1780 | V29VodInfo | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 2 | 4 |
| NativeLayout.kt L1812 | V29VodPlaylist | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 1 | 4 |
| NativeLayout.kt L1847 | V33VodClockBadge | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 0 | 0 |
| NativeLayout.kt L1859 | V33VodWeatherIcon | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 0 | 0 |
| NativeLayout.kt L1954 | NexoPresenterName15 | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 4 |
| NativeLayout.kt L1969 | R17PresenterOutline | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 1 |
| NativeLayout.kt L1989 | R17PresenterSeal | [OttFrame](../src/components/player/tv/OttFrame.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) [OttWatch](../src/components/player/tv/OttWatch.tsx) [R30Pause](../src/components/player/tv/R30Pause.tsx) | 0 | 4 |
| NativeLayout.kt L1998 | R18WeatherAlert | [NexoTvClimateHeader](../src/components/player/tv/NexoTvClimateHeader.tsx) | 0 | 0 |
| NativeLayout.kt L2006 | R18ProfileBackdrop | [OttProfiles](../src/components/player/tv/OttProfiles.tsx) [R30Guest](../src/components/player/tv/R30Guest.tsx) | 0 | 5 |
| NativeLayout.kt L2040 | R20UpcomingPrograms | [OttScheduleGrid](../src/components/player/tv/OttScheduleGrid.tsx) | 0 | 0 |
| NativeMosaic.kt L43 | NativeMosaic | [OttNativeMosaic](../src/components/player/tv/OttNativeMosaic.tsx) [r30Mosaic](../src/components/player/tv/r30Mosaic.ts) [AudioPlayerScreen](../src/pages/player/AudioPlayerScreen.tsx) | 4 | 6 |
| NativeMusicWake.kt L1 | matches, reset, observe, interval, now, healthy, await, reconnectIfNeeded, onFailure, onResponse, onOpen, onMessage, onClosed, onClosing, gatewayDisconnected, disconnected, close | [Player](../src/pages/Player.tsx) | 0 | 0 |
| NativePanels.kt L118 | InteractionCards | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 2 | 2 |
| NativePanels.kt L140 | InteractionThinIcon | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 1 |
| NativePanels.kt L163 | InputBox | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 0 |
| NativePanels.kt L168 | NativePanel | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 0 |
| NativePanels.kt L180 | NativeSearchCepPanel | [R30Panels](../src/components/player/tv/R30Panels.tsx) | 0 | 0 |
| NativePanels.kt L189 | NativeSearchContent | [R30Panels](../src/components/player/tv/R30Panels.tsx) | 0 | 0 |
| NativePanels.kt L223 | NativeCepContent | [NexoTvClimateHeader](../src/components/player/tv/NexoTvClimateHeader.tsx) | 0 | 0 |
| NativePanels.kt L258 | NativeInteractionPanel | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 1 | 0 |
| NativePanels.kt L278 | NativeInteractionHeader | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 0 |
| NativePanels.kt L291 | NativeHistoryContent | [NexoTvHistoryCarousel](../src/components/player/tv/NexoTvHistoryCarousel.tsx) | 0 | 4 |
| NativePanels.kt L324 | NativeWeatherContent | [NexoTvWeatherPanel](../src/components/player/tv/NexoTvWeatherPanel.tsx) | 0 | 2 |
| NativePanels.kt L358 | NativeLyricsContent | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 2 |
| NativePanels.kt L368 | NativeSyncPanel | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 0 |
| NativePanels.kt L407 | NativeInteractionBanner | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 0 |
| NativePanels.kt L468 | R19WaveIcon | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 0 |
| NativePanels.kt L470 | R19FixHeaderIcon | [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 0 |
| NativePerformance.kt L22 | NativePerformanceOverlay | [R30Performance](../src/components/player/tv/R30Performance.tsx) | 0 | 0 |
| NativePreroll.kt L73 | NativePreroll | [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 3 | 19 |
| NativePreroll.kt L271 | CreativeQr | [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 0 | 0 |
| NativePreroll.kt L284 | SmartMusicCard | [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 0 | 1 |
| NativePrerollFrequency.kt L1 | get, eligible, enter, played, home | [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 0 | 0 |
| NativeProductAd.kt L37 | NativeProductAd | [OttCommercialSlot](../src/components/player/tv/OttCommercialSlot.tsx) | 0 | 0 |
| NativeRewards.kt L56 | NativeRewardOverlay | [OttNativeRewards](../src/components/player/tv/OttNativeRewards.tsx) | 3 | 10 |
| NativeRewards.kt L106 | NativeV22Coin | [OttNativeRewards](../src/components/player/tv/OttNativeRewards.tsx) | 0 | 0 |
| NativeRewards.kt L118 | NativeRewardHost | [OttNativeRewards](../src/components/player/tv/OttNativeRewards.tsx) | 0 | 0 |
| NativeRewards.kt L143 | PositivaRollingPoints | [OttNativeRewards](../src/components/player/tv/OttNativeRewards.tsx) | 0 | 2 |
| NativeServerClock.kt L1 | observe, now | [Player](../src/pages/Player.tsx) | 0 | 0 |
| NativeServices.kt L1 | v27CachedRows, v27CachedProfile, v27Memo, v27UserKey, v27Invalidate, key, save, stored, request, access, restore, account, clear, logout, newPair, pollPair, rpc, tokenSubject, rpcForUser, listenerFilter, listenerProfile, updateListenerProfile, polls, listenerGateway, reportHomeAd, localListenerPoll, localQuizResult, submitLocalListenerVote, v25RankingHidden, v25SetRankingHidden, v25Chat, loadChat16, v31ChatAuthors, v28RealAvatar, v25ChatAction, chat, listAccountLikes, v27LoadLikes, likeQuery, liked, v31SetLike, toggleLike, hasSavedProduct, saveProduct, historyReward, pointsTotal, removeAccountLike, v33YoutubePlaylist, v33CachedYoutubeClip, v30FindAlternateClip, normal, words, v23FindClip, v24Token, v24Top10List, v24Top10Mutate, v23RankingEnabled, v23RankingOptIn, v23Ranking, v27LoadRanking, v23SendFriend, friendProfileId, friends, v27LoadFriends, changeFriend, nudge, receivedNudges, markNudge | [PlayerHome](../src/pages/player/PlayerHome.tsx) [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 0 |
| NativeSmartAudio.kt L1 | onConfigure, onFlush, queueInput, buildAudioSink, reset, update | [tvAudio](../src/components/player/tv/tvAudio.ts) [Player](../src/pages/Player.tsx) | 0 | 0 |
| NativeSmartSync.kt L1 | normalizedLabel, accept, enrich, resetPlayback, timedMetadata, matches, at, delaySeconds, resolve | [Player](../src/pages/Player.tsx) | 0 | 0 |
| NativeTrackMotion.kt L24 | NativeTrackText | [OttWatch](../src/components/player/tv/OttWatch.tsx) [OttWatchArtistCycle](../src/components/player/tv/OttWatchArtistCycle.tsx) [useNexoAudioIdle](../src/components/player/tv/useNexoAudioIdle.ts) | 0 | 2 |
| NativeTrackMotion.kt L30 | TrackMaskedLine | [OttWatch](../src/components/player/tv/OttWatch.tsx) [OttWatchArtistCycle](../src/components/player/tv/OttWatchArtistCycle.tsx) [useNexoAudioIdle](../src/components/player/tv/useNexoAudioIdle.ts) | 0 | 4 |
| NativeTrackMotion.kt L38 | NativeAnimatedAudioCover | [OttWatch](../src/components/player/tv/OttWatch.tsx) [OttWatchArtistCycle](../src/components/player/tv/OttWatchArtistCycle.tsx) [useNexoAudioIdle](../src/components/player/tv/useNexoAudioIdle.ts) | 0 | 4 |
| NativeTrackMotion.kt L49 | audioElementMotion | [OttWatch](../src/components/player/tv/OttWatch.tsx) [OttWatchArtistCycle](../src/components/player/tv/OttWatchArtistCycle.tsx) [useNexoAudioIdle](../src/components/player/tv/useNexoAudioIdle.ts) | 0 | 1 |
| NativeTrackMotion.kt L54 | NativeAudioTrackLines | [OttWatch](../src/components/player/tv/OttWatch.tsx) [OttWatchArtistCycle](../src/components/player/tv/OttWatchArtistCycle.tsx) [useNexoAudioIdle](../src/components/player/tv/useNexoAudioIdle.ts) | 0 | 4 |
| NativeV22Chat.kt L47 | NativeV22ChatPanel | [WebLiveChat](../src/components/player/tv/WebLiveChat.tsx) | 1 | 8 |
| NativeV23Social.kt L121 | NativeV25RankingPrivacy | [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 0 |
| NativeV23Social.kt L130 | NativeV23Ranking | [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 1 |
| NativeWeatherIcon.kt L19 | NativeWeatherIcon | [NexoTvClimateHeader](../src/components/player/tv/NexoTvClimateHeader.tsx) | 0 | 1 |
| NativeYoutubeAdapter.kt L221 | NativeYoutubeEmbed | [R30Vod](../src/components/player/tv/R30Vod.tsx) | 0 | 0 |
| NexoHomeLoading.kt L15 | NexoHomeLoading | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 10 | 0 |
| NexoHomeLoading.kt L24 | NexoProgramLoading | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 0 |
| NexoHomeLoading.kt L30 | NexoHomeImage | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 0 |
| NexoHomeLoading.kt L37 | NexoScheduleSpinner | [NexoTvScheduleGridPortraits](../src/components/player/tv/NexoTvScheduleGridPortraits.tsx) | 0 | 1 |
| NexoHomeLoading.kt L42 | NexoScheduleLoading | [NexoTvScheduleGridPortraits](../src/components/player/tv/NexoTvScheduleGridPortraits.tsx) | 0 | 0 |
| NexoProfileSkeleton.kt L13 | NexoSkeleton | [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) [OttProfiles](../src/components/player/tv/OttProfiles.tsx) | 0 | 1 |
| NexoProfileSkeleton.kt L18 | NexoProfileRowSkeleton | [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) [OttProfiles](../src/components/player/tv/OttProfiles.tsx) | 1 | 0 |
| NexoProfileSkeleton.kt L31 | NexoProfileSkeleton | [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) [OttProfiles](../src/components/player/tv/OttProfiles.tsx) | 2 | 0 |
| NexoProfileSkeleton.kt L38 | NexoMyStationSkeleton | [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) [OttProfiles](../src/components/player/tv/OttProfiles.tsx) | 1 | 0 |
| NexoProfileSkeleton.kt L46 | NexoLikesSkeleton | [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) [OttProfiles](../src/components/player/tv/OttProfiles.tsx) | 0 | 0 |
| NexoProfileSkeleton.kt L49 | NexoFriendsSkeleton | [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) [OttProfiles](../src/components/player/tv/OttProfiles.tsx) | 0 | 0 |
| NexoProfileSkeleton.kt L52 | NexoLoadingCover | [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) [OttProfiles](../src/components/player/tv/OttProfiles.tsx) | 0 | 0 |
| NexoTvParity.kt L1 | nexoStationAccent, nexoStationPalette | [R30Web](../src/components/player/tv/R30Web.css) [R30Guest](../src/components/player/tv/R30Guest.tsx) | 0 | 0 |
| NexoV8Ui.kt L37 | NexoV8Confirm | [R30Panels](../src/components/player/tv/R30Panels.tsx) | 0 | 2 |
| NexoV8Ui.kt L61 | NexoV8OfflineMessage | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 1 |
| NexoV8Ui.kt L72 | NexoV8AnimatedBadge | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 5 |
| NexoV8Ui.kt L82 | NexoV8Speaker | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 0 |
| NexoV8Ui.kt L89 | NexoV8MosaicIcon | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 0 |
| NexoV8Ui.kt L93 | NexoV8TrackLoading | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 0 |
| NexoV8Ui.kt L96 | NexoV8VideoLoading | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 1 | 0 |
| NexoV8Ui.kt L99 | NexoV8TileLoading | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 0 |
| NexoV8Ui.kt L104 | NexoV8ChannelLoading | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 16 | 0 |
| NexoV8Ui.kt L112 | NexoV8LoadingDecoration | [R30Panels](../src/components/player/tv/R30Panels.tsx) [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) [OttSkeleton](../src/components/player/tv/OttSkeleton.tsx) | 0 | 1 |
| NexoV9Streaming.kt L15 | NexoV9StreamingIndicator | [OttWatch](../src/components/player/tv/OttWatch.tsx) [tvAudio](../src/components/player/tv/tvAudio.ts) | 0 | 0 |
| NexoV9Streaming.kt L25 | NexoV9PlayerWaiting | [OttWatch](../src/components/player/tv/OttWatch.tsx) [tvAudio](../src/components/player/tv/tvAudio.ts) | 0 | 0 |
| PcmSpectrum.kt L88 | SpectrumBars | [OttAudioSpectrum](../src/components/player/tv/OttAudioSpectrum.tsx) | 0 | 0 |
| PositivaBreakTimeline.kt L1 | resolve, entry, safeOffset | [TvCommercialPlayback](../src/components/player/tv/TvCommercialPlayback.tsx) | 0 | 0 |
| R19SmartBackground.kt L90 | R19ArtistLayer | [OttWatchArtistCycle](../src/components/player/tv/OttWatchArtistCycle.tsx) | 0 | 0 |
| R20BackgroundPolicy.kt L1 | wide, norm, isDuo, isOverride, allowed | [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R20ChatRows.kt L1 | nativeChatRows | [WebLiveChat](../src/components/player/tv/WebLiveChat.tsx) | 0 | 0 |
| R20CommunityVoting.kt L77 | R20CommunityVoting | [OttBattle](../src/components/player/tv/OttBattle.tsx) [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) | 0 | 0 |
| R20CommunityVoting.kt L181 | R20VoteContent | [OttBattle](../src/components/player/tv/OttBattle.tsx) [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) | 0 | 0 |
| R20CommunityVoting.kt L215 | R20BattleChoice | [OttBattle](../src/components/player/tv/OttBattle.tsx) [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) | 0 | 0 |
| R20CommunityVoting.kt L233 | NativePollAnswer | [OttBattle](../src/components/player/tv/OttBattle.tsx) [OttInteractivity](../src/components/player/tv/OttInteractivity.tsx) | 0 | 0 |
| R20Lyrics.kt L1 | normalize, cleanTitle, cleanArtist, artistVariants, encode, text, request, match, lookup | [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R21PlayerRules.kt L1 | r21ScheduleIndex | [OttScheduleGrid](../src/components/player/tv/OttScheduleGrid.tsx) [useR30Motion](../src/components/player/tv/useR30Motion.ts) | 0 | 0 |
| R21PlayerUi.kt L25 | rememberR21VideoTrackWindow | [OttWatch](../src/components/player/tv/OttWatch.tsx) [useR30Motion](../src/components/player/tv/useR30Motion.ts) | 0 | 0 |
| R21PlayerUi.kt L33 | R21VideoTrackOverlay | [OttWatch](../src/components/player/tv/OttWatch.tsx) [useR30Motion](../src/components/player/tv/useR30Motion.ts) | 1 | 4 |
| R22InteractionIcon.kt L16 | R22InteractionIcon | [OttInteractionShared](../src/components/player/tv/OttInteractionShared.tsx) | 0 | 1 |
| R22LandscapePhotos.kt L1 | enc, nameMatches, clean, fetch, find, collect | [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R23HomeCards.kt L43 | R23HomeCards | [R30Home](../src/components/player/tv/R30Home.tsx) | 1 | 3 |
| R23HomeCards.kt L130 | R23HomeCard | [R30Home](../src/components/player/tv/R30Home.tsx) | 1 | 2 |
| R23Rules.kt L1 | homeShift, cardOpacity, neighborOrder, commonsLicense | [R30Home](../src/components/player/tv/R30Home.tsx) | 0 | 0 |
| R24Rules.kt L1 | artistKey, landscape, aspectScore, nameMatches | [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R24SmartBackground.kt L1 | candidates, alternatives, deezer, decode, source, filtered, discover, discoverAll, first, tryPool | [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R24SmartNavigation.kt L1 | r24SpatialFocusProperties | [useOttRemote](../src/components/player/tv/useOttRemote.ts) | 0 | 0 |
| R25Motion.kt L25 | R25MiniMetadata | [R30Social](../src/components/player/tv/R30Social.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) | 0 | 4 |
| R25Motion.kt L49 | R25RankMetadata | [R30Social](../src/components/player/tv/R30Social.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) | 0 | 4 |
| R25Motion.kt L69 | R25Digits | [R30Social](../src/components/player/tv/R30Social.tsx) [OttHome](../src/components/player/tv/OttHome.tsx) | 0 | 4 |
| R25Rules.kt L1 | upward, changedDigitDelays, digitDelay | [R30Social](../src/components/player/tv/R30Social.tsx) | 0 | 0 |
| R26ChannelInvitation.kt L19 | R26ChannelInvitation | [useR30Motion](../src/components/player/tv/useR30Motion.ts) [OttWatch](../src/components/player/tv/OttWatch.tsx) | 0 | 2 |
| R26Rules.kt L1 | canTryArtistCrop, cropOffset | [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R27FocusRing.kt L1 | r27FocusRing | [R30Web](../src/components/player/tv/R30Web.css) | 0 | 0 |
| R27Rules.kt L1 | nextBanner, barFill, visibleCredit | [R30Home](../src/components/player/tv/R30Home.tsx) [R30Web](../src/components/player/tv/R30Web.css) | 0 | 0 |
| R28Rules.kt L1 | ownedActive, blackBadge, deezerHost | [r30Channels](../src/components/player/tv/r30Channels.ts) [R30Web](../src/components/player/tv/R30Web.css) | 0 | 0 |
| R28StationUi.kt L1 | r28BadgeInk, r28IsDeezerPortrait, r28ScopedPayload | [R30Web](../src/components/player/tv/R30Web.css) | 0 | 0 |
| R29BackgroundRules.kt L1 | orderedArtists, scopeKey, validAge, variant | [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R29TopBackgrounds.kt L1 | sizeOf, digest, approvalKey, valid, dir, loadDisk, read, save, saveDisk, load, warm | [R30Home](../src/components/player/tv/R30Home.tsx) [r30Media](../src/components/player/tv/r30Media.ts) | 0 | 0 |
| R30PerformanceRules.kt L1 | acceptRefresh, previewIndices | [PlayerHome](../src/pages/player/PlayerHome.tsx) [OttNativeMosaic](../src/components/player/tv/OttNativeMosaic.tsx) | 0 | 0 |
| StartupSplash.kt L33 | StartupSplash | [R30Startup](../src/components/player/tv/R30Startup.tsx) [PlayerHub](../src/pages/player/PlayerHub.tsx) [SplashScreen](../src/pages/player/SplashScreen.tsx) | 0 | 5 |
| TvViewport.kt L52 | TvViewport | [OttFrame](../src/components/player/tv/OttFrame.tsx) [R30Startup](../src/components/player/tv/R30Startup.tsx) | 0 | 0 |

## Controle de alterações

Foram lidos 61 arquivos Kotlin e identificadas 148 declarações Compose. Para conferir uma linha, use `git show e2366456b:firetv/native-tv/src/main/kotlin/br/com/nexobrasil/nexoplayer/nativecore/NativeLayout.kt` com o arquivo da tabela.

SHA-256 dos arquivos Web mapeados com finais de linha LF

| Arquivo | SHA-256 |
|---|---|
| src/components/player/tv/NexoTvClimateHeader.tsx | 80fa5ed3add94e0cc678761c0f4109ccf158ba76344813839f80a258a63c21ee |
| src/components/player/tv/NexoTvHistoryCarousel.tsx | 3e035023b98d357fd6998591e65ff851c38d4cf3342ac482009535396666bae8 |
| src/components/player/tv/NexoTvScheduleGridPortraits.tsx | a74851d6225d84a538af0d67c2cbe3b896f3d10d796f823106f2cd4cab13eadd |
| src/components/player/tv/NexoTvWeatherPanel.tsx | f099c67ae2e581662524e893bc5005da74a65e8f6e71e536619a8c4697dd0d96 |
| src/components/player/tv/OttAudioSpectrum.tsx | 7025fd9ed81cbaaff63cb7f6ad5e808ac73b5bcebba8d91005bd3f1b23b8f1bc |
| src/components/player/tv/OttBattle.tsx | fdf89afa2bafea55afe33738ebeb43cfba5404fd67643c7aafc25127e3d73593 |
| src/components/player/tv/OttCommercialSlot.tsx | 32a25383bf8fbfe1d48f2e38496765c6afbc28f3519047f4e2c4c1585e730291 |
| src/components/player/tv/OttFrame.tsx | 4a53d9475747ee1c4ab12625e0327089cd79e2a0b384ea1726971c703693e79e |
| src/components/player/tv/OttHome.tsx | 707dcbcaf5733d734db429568425f275a0c7c7e3b474137e6d3f0951c8f7c954 |
| src/components/player/tv/OttInteractionShared.tsx | 9c43a157d9837295a0d86100da3037f73b949a284fba29f1b9cd8b406ea60fdf |
| src/components/player/tv/OttInteractivity.tsx | dbee0793fb1f721a68f484a53097a944c39e0c8a925bf3bd5381dee00db0be9a |
| src/components/player/tv/OttMyRadio.tsx | 6ff53a4d6c7e5def8b1b207b6b3b878da8dd2c1aff28ccb3ec1ed575e9bd7770 |
| src/components/player/tv/OttNativeMosaic.tsx | 8a3ae4ebb43027c93627c0e074eedfdf4a8c8c29c497162f362e3ccccaa82e7e |
| src/components/player/tv/OttNativeRewards.tsx | c9a0f32285b85493ee7ee415994e3e9bd683a6abf01d1c1189508d4e63c162c8 |
| src/components/player/tv/OttPair.tsx | 604ae89834c4a07257070c992a9957334341c5aedb2413ccfe045d1ff6672b78 |
| src/components/player/tv/OttProfiles.tsx | 63a61ccc8b805e0a38979234dcd1ea37a04c55e92137613ff095dfad790f8a3e |
| src/components/player/tv/OttScheduleGrid.tsx | 3eed1f8e16d21cd214345e92c2fd18f40e361365e10d2c324ac0052b80e01c64 |
| src/components/player/tv/OttSkeleton.tsx | e8456fa6e4bc5beea112f11b0f91e37897a46036082089a74bfc063aed83d16c |
| src/components/player/tv/OttWatch.tsx | 48d0124bad5333ac8c863a25ac121d8d96b7baaa210bfe4fa15b4c1962699451 |
| src/components/player/tv/OttWatchArtistCycle.tsx | eaec027811305675035092ce2c0a873333104da7dd4a77bbde79320d50813bb4 |
| src/components/player/tv/R30Catalog.css | f05d28499943a1787782fb7dd55a46d46c8bd743679647d91c05edbd5021ac67 |
| src/components/player/tv/R30Catalog.tsx | da8f1f5832b05afb43e948e8bc2001c5ab94ea2d2746075430c3310787b46b50 |
| src/components/player/tv/r30Channels.ts | 8a7499e7e294954cab607da4cbe437cb37cc19777e6853614ffbaa8fe6d198df |
| src/components/player/tv/R30Guest.css | 3f6deda9e087590c366610e608c61e20c14d44ffe6a45f3be9bb32194da0889b |
| src/components/player/tv/R30Guest.tsx | 80779369fb0fea905ea01e03e30d44f0af69b70608411b08c67c9cef132ed664 |
| src/components/player/tv/R30Home.tsx | e70ea591ec2874fd2c89b2be4628bf3cfeb552cdb32c986de9668daba3e57ff9 |
| src/components/player/tv/r30Media.ts | 651cfa8d6c800ed7ab83ab9b5b935136eb3bf12af3471752b731a87632225363 |
| src/components/player/tv/r30Mosaic.ts | b5215b72367cf700ab008884ac4362586f5fb429b9870e0fe2300e5c500117f0 |
| src/components/player/tv/R30Panels.css | d7483d9c6fca79a37adab81776361a1b91acf15671ff450d7364a38e6063b690 |
| src/components/player/tv/R30Panels.tsx | 5fa56085862ca3a56e775179c8ba041ad89b54eea56560b4c8a0dc841035fcb1 |
| src/components/player/tv/R30Pause.tsx | d9c0e8309154e790d427c5de83a69c4479c390867f72212e879ffb8c16b99b8c |
| src/components/player/tv/R30Performance.tsx | 5c6f19ffdcb14c711b0aec7c6a3c406217b43b9ba084c13c945257bd557b9386 |
| src/components/player/tv/R30Social.tsx | 04c244194ad414b8bc9c68979b83e3936c2d7406719c7e8c5ad8b222d7ef7349 |
| src/components/player/tv/R30Startup.css | f14d836363605a323314ca6ca83751279d564e1318768b2d2d086c9c1bce314b |
| src/components/player/tv/R30Startup.tsx | c461197b8898081498ce848adb97d0fdcf0687bbf3d1853dca257f6ce80ff292 |
| src/components/player/tv/R30Vod.css | dce3a5d1867ad034416ac8bc0dd7f70b42a586d45ddd45659399bab7dff31664 |
| src/components/player/tv/R30Vod.tsx | 3e2ab94ff21a7a803aab39f3d5e87356f7cc50ee116947d66ddefaa1ca12045f |
| src/components/player/tv/R30Web.css | c235b6ac91537ba523a552c310cda876ae798bf54b3b1d9e6bc02f6188ec0856 |
| src/components/player/tv/tvAudio.ts | e1aba8e2bebbe5fc6cf14525af78b6e226c316cd2888ec855022e59ff9ead60f |
| src/components/player/tv/TvCommercialPlayback.tsx | d4002d411ee057e7bdfe5c86218dcc2fd4737db0edf5a7d6abcb8eed4e732ff7 |
| src/components/player/tv/TvProgramReminders.tsx | f92a2904425ede21306425e7a67485f03256e50c9f24fa183e2c9631e13e6614 |
| src/components/player/tv/useNexoAudioIdle.ts | 9ffa6359882b9a8d90b91dc84989c7c22cb5474e892b36bc65be0d158d598665 |
| src/components/player/tv/useOttRemote.ts | 6cc47e0ed8cf9c9e47d11420b342c07ec3e0448f91c27717e37fbcc9d9630f93 |
| src/components/player/tv/useR30Motion.ts | d7d6306585d0465a11ec90f8d0640f6c25579b98e7b105814e7475073e214914 |
| src/components/player/tv/WebLiveChat.tsx | 4846bf1150bd6e7378376053dfa83c2981798788ead4814950c7fa24be6d3376 |
| src/pages/Player.tsx | b33106a703d87fba444fa8654f03af1b93c9f7fadb5c0ab5900df7dc9256b0c0 |
| src/pages/player/AudioPlayerScreen.tsx | 4857c2a355771dbc8e49644a4441533b06e48115774702f9e55bfe7e48dcf099 |
| src/pages/player/PlayerHome.tsx | 2451848f1463b73039dcf8b6f66e5477813df4b271bfacaf7854110a1e0ce0c8 |
| src/pages/player/PlayerHub.tsx | c1f01bf27ea8ad40cf82feb42aae489d63d7c0421bbd8b7ced67b080d8cf0dbb |
| src/pages/player/SplashScreen.tsx | 4f13f6d1abcaa5edaa193f1819de3b73e3a793248360c5d371e89b372dd0b88b |
