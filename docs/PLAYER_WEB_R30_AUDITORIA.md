# Player Web e TV 0.1.80

Revisão de 14/12/2026. Referência Android da PR 384 em `e2366456b4bef31e911ac01b8d097dcf1371232f`. Árvore de trabalho Web em `ec0188b5f` com alterações locais. A versão pública Web foi mantida. Não há certificação de equivalência integral.

O [inventário por componente](PLAYER_WEB_R30_INVENTARIO.md) relaciona 61 arquivos Kotlin, 148 declarações Compose identificadas e 50 arquivos Web associados. A associação é estática. Ela não valida os pixels, os eventos ou as regras de negócio. Para detectar mudanças nas fontes mapeadas execute `node scripts/audit-player-r30.mjs --check`.

## Percurso revisado

| Etapa | Fonte Android | Resultado da revisão Web e limite da evidência |
|---|---|---|
| Inicialização | StartupSplash, TvViewport, NativeActivity | Logo central em 384 × 356,4, texto de 29,76 unidades, três pontos a cada 500 ms, rodapé a 84 unidades da base. O áudio começa em espera sem som. A Web aproveita os metadados públicos do carregamento inicial. O sincronismo do primeiro evento musical e a restauração offline não foram demonstrados equivalentes ao Android. |
| Identidade | NexoTvParity, NativeLayout, R18ProfileBackdrop | Fonte Montserrat, logos de partida e dois WebP da Positiva conferidos pelos objetos Git da PR. A Interativa usa o fundo em gradiente. O navegador adapta a geometria em retrato. |
| Visitante | NativeProfiles, ProfileCircle | Seleção, nome com limite de 60 caracteres, nove avatares originais, prévia, salvar e cancelar. No Chrome, o visitante editado entrou na Home com o nome e a imagem selecionados. Persistência local da sessão. |
| Conta e pareamento | NativeAccountProfiles, NativePairPanel | A Web mantém OAuth do navegador. Seleção de perfil, edição, criação, confirmação de saída e ações do ouvinte têm cobertura isolada. Não houve autenticação real, pareamento físico ou gravação remota. |
| Minha rádio | NativeMyStation, NativeFriends, NativeV23Ranking | Início, Amigos, Músicas curtidas e Top ouvintes. A seleção de músicas do Top 10 fica junto às curtidas. Permissões, dados privados, privacidade do ranking e operações sociais dependem de validação com conta. |
| Home | R23HomeCards, HomeProgramInfo, R27Rules | No Chrome 1920 × 1080 o primeiro cartão ficou em (265,260) com 1140 × 480 e título de 35 px. Indicadores a partir de (265,775), animação do cartão de 440 ms e rotação de 7 s. A escolha de fotos e os créditos não têm equivalência completa comprovada. |
| Carregamento interno | NexoHomeLoading, NexoProfileSkeleton, NexoV8Ui | O esqueleto da Home usa as posições e a pulsação nativas. Os estados de espera de amigos, curtidas, perfis e falhas de mídia continuam com componentes compartilhados que exigem comparação visual. |
| Busca | NativeSearchCepPanel, NativeSearchContent | Teclado QWERTY, números, espaço, apagar, limpar, busca física, limite de 120 caracteres, 24 resultados e três recentes por escopo. A letra Q retornou resultados reais no Chrome. |
| Programação | Schedule, R20UpcomingPrograms | A Home abre a grade. Ouvir e Assistir usam uma faixa horizontal com horário, programa e apresentadores. Sete dias em Brasília, prioridade da data variável e um item por horário. Testado avanço e retorno no áudio real. |
| Ouvir | NativeSmartAudio, NativeTrackMotion, PcmSpectrum | No teste Positiva o elemento foi o mesmo na Home, em Ouvir e no retorno. O relógio avançou de 4,48 a 12,61 s sem evento de pausa. O teste anterior revelou reinicialização durante a decisão de publicidade. O ajuste mantém a conexão existente durante a consulta. Não foi feita aferição acústica ou de sincronismo por amostra. |
| Assistir | WatchHeader, R21VideoTrackOverlay, VideoChannelCard | Vídeo de 1920 px de largura decodificado, rádio em espera silenciosa e retorno ao áudio. Controles de vídeo por 3 s e música de 2 a 6 s. O seletor de canal nativo deixa 42 unidades expostas quando recolhido. |
| Mosaico | NativeMosaic, R30PerformanceRules | O fluxo Web usa o vídeo principal e o secundário. O mosaico com múltiplos decodificadores e as prévias de YouTube precisam de validação própria. |
| Catálogo | NexoV18Catalog, NexoV18Card | Grupos por nome, cartões de 344 × 504, Top 10, episódios ordenados e sem repetições. Testado com dados locais isolados. Ainda falta confrontar os retratos rotativos e os estados de erro de cada playlist com a referência em execução. |
| Reprodução sob demanda | NexoV18VodPlayer, V29VodTimeline, V29VodPlaylist | Player Web com uma instância, controle de posição, fila, retorno e posição por conta, perfil e emissora. Teste de eventos simulado para pausa, término, avanço e descarte. Recuperação de clipe rejeitado testada com decodificador isolado. Sem reprodução autenticada no YouTube. NativeActivity.selectCatalogEpisode troca o episódio diretamente na fila automática, sem exigir anúncio a cada troca. |
| Histórico, clima, letras, CEP | NativePanels, NativeWeatherIcon, R20Lyrics | Mapeados para os painéis Web. Letra real aberta e fechada no Chrome da Interativa. Não foram comprovadas todas as transições, as mensagens de erro ou as previsões com CEP cadastrado. |
| Interatividade | NativeCommunity, NativeV22Chat, R20CommunityVoting, NativeRewards | Convite de login e retorno conferidos. Leitura de chat e regras de conta têm testes isolados. Votos, envio de mensagem, batalha e pontos reais não foram exercitados. |
| Publicidade | NativePreroll, NativeAdMetrics, NativeProductAd, PositivaBreakTimeline | Mantidos o bloqueio de anúncio confirmado, as regras de pular e a frequência compartilhada. Sem validação de todos os criativos ou eventos de faturamento. |
| Diagnóstico | NativePerformance | Três pressionamentos de Menu mostram medições locais disponíveis no navegador. Memória JS e frames de vídeo não equivalem às medições de JVM e ExoPlayer. Não foi introduzido polling adicional. |

## Critério de homologação

A comparação física exige capturas da mesma variante e do mesmo estado de dados no APK de referência, além de uma sessão autorizada para operações privadas. Não houve dispositivo em `adb devices`. Os testes em Chrome cobrem o build local nas rotas `/:userSlug/player` e `/:userSlug/player/watch`. Nenhuma gravação de produção foi usada para simular paridade.

## Continuação de 14/12/2026

- NativePanels em 1920 × 1080. O Chrome mediu a letra em x 1350, y 155, largura 470 e altura 730. Cabeçalho e conteúdo deixaram de se sobrepor. A consulta retornou a letra, o áudio continuou ativo e Escape fechou o painel.
- NativeMosaic. Geometria do par vertical e de linhas incompletas testada. O vídeo principal continua montado, há um segundo decodificador e os demais cartões exibem a capa até receberem foco. A estratégia limita as prévias simultâneas. Falta comparação com o APK para combinações de YouTube e streams diretos.
- NativePauseAds. A peça pode ser imagem, vídeo ou HLS mudo em repetição. O cartão de programa ou episódio oferece retorno ao conteúdo. Testes locais de formato, foco e retomada. Sem validação de impressões em produção.
- NativeAccountProfiles. Ranking em perfil secundário, isolamento das curtidas e bloqueio de leitura com identidade divergente. Sessões simuladas apenas em memória.
- NexoV18VodPlayer. Controles por oito segundos, informações da próxima música entre 30 e 21 segundos restantes, nova tentativa e busca limitada de alternativa para o Top 10. A rejeição não avança a fila. A cobertura local não comprova a resposta de campanhas reais ou autorização do YouTube.
