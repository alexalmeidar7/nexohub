
# Nexo Player TV — passagem de trabalho

## 26/11/2026 — estado relatado no encerramento da sessão

**Base:** código local em `nexohub-git`, incluindo as últimas mudanças do Codex na Home. O snapshot remoto e os ZIPs anteriores não comprovam o estado atual do PC. Confirmar localmente antes de alterar.

**P0 — próxima sessão:** identificar a divergência real Preview × Fire TV (rota, componente, CSS, asset servido, parâmetros de TV e cache). Houve uso comprovado de build antigo `artifacts/positiva-debug-webview` em 8080 nesta sessão; depois foi orientado usar `dist`. Não presumir que a divergência atual seja a mesma causa. Conferir em ambos os dispositivos antes de outras correções.

**Pendentes relatados pelo usuário:**
- Blink na Home permanece, mesmo após correção do Codex da atualização de hora certa. Preservar a correção existente e capturar o problema real.
- Ícones do tempo: Rounded Bold, branco, flat, animados e maiores; opção 02 aprovada, ainda visualmente incorreta.
- Popup de programa: Preview e Fire TV exibem layouts diferentes; unificar implementação e preservar respiros, botão Voltar e foto.
- Pre-Roll: botão Pular não apareceu no Preview nem com 2 s restantes; deve surgir nos últimos 5 s, à direita do contador, com foco transferido do QR. Decidir elegibilidade antes de mostrar canal.
- Borda de perfil já foi reportada cortada/duplicada; confirmar estado atual. Apenas contorno externo branco afastado, sem recorte.

**Regressões a proteger (não declarar validadas sem teste):**
- Navegação ↑↓ confinada ao menu lateral; → Grade/Home Banner; na tela de áudio Play/Pause ↑↓ para setas superior/inferior; → botão à direita mais próximo. Na tela de vídeo, foco inicial Play/Pause ao reaparecerem controles.
- Áudio sem cortes ou duplicação entre Splash/Perfis/Home/Ouvir; ao voltar de vídeo, áudio preparado em espera silenciosa, quando suportado. Vídeo inicia automaticamente e recupera falhas sem repetir anúncios. Preparar dados e imagens durante Splash sem bloquear tarefas opcionais.
- Grade e popup animados, navegação vertical suave, fotos pré-carregadas, banner mantido montado atrás da grade e durante interatividade.
- Fundo mantém imagem anterior até próxima pronta; ciclo 20 s artista / 10 s gradiente. Smart Sync e cache preservados, sem consultas extras.

**Testes:** Codex relatou build, tipos e testes isolados na Fire TV; o usuário voltou a observar blink. Portanto não está resolvido. Não há validação independente da versão atualmente em execução neste registro.

**Próximo registro:** adicionar data, base local, alterações efetivas, resultados e pendências aqui.


## 27/11/2026 — Cadastro Smart Break HMO/HMD (PR independente)

Base main 251727f. Componente PlayerAdsPage compartilhado: categorias por emissora em dashboard_items.smart_break_categories_v1, gravação otimista sem fallback destrutivo; nomes e modelos editáveis, arquivamento lógico, sete categorias iniciais; campos e vídeo opcionais para Smart Break, foto automática com cache e URL alternativa, preço/descrição/CTA com prévia QR, múltiplos SBS de entrada/saída. Mídias e metadados existentes preservados, sem alteração de schema. Edge public-player-ads versionada a partir da v4 de produção, metadados adicionais e SBS separado do array de reprodução legado. Não implantada em produção nesta tarefa; sem alterações no app TV ou PR #327. Sorteio SBS, box real de compra e exibição de metadados serão implementados na PR de TV. Testes unitários adicionados; CI, HMO/HMD e funcionamento offline pendentes de validação. PC local não acessível, alterações feitas apenas em branch remota a partir da main.

## 27/11/2026 — Nexo TV nativo, 0.1.16 (PR #327)

Base remota: a5aa947 (0.1.15); correções no módulo firetv/native-tv, sem alteração de HMD/HMO, WebView ou banco. Transições de perfis e áudio, capa clicável para curtidas, patrocinador 283×283u, bandeja de vídeo abaixo do Agora com elevação por foco, contorno da publicidade, pré-carga do banner e redução de recomposição do mini-player. Smart Sync rejeita timestamps anteriores e usa dados ao vivo explicitamente não sincronizados quando não há referência temporal; Smart Audio tenta efeito de plataforma alternativo se DynamicsProcessing falhar. Adicionado teste de regressão de recuperação de metadados. Build e teste físico ainda não confirmados. Conferir na TV banners reais, sincronismo audível, nivelamento e foco antes de merge; alternativa LoudnessEnhancer não comprova paridade de normalização entre fontes.

## 27/11/2026 — Nexo TV 0.1.17 (PR #327)

Base ee68d38, build 0.1.16 aprovado; usuário reportou banner, diferenças de volume, Smart Break, histórico e navegação. Alterações nativas: seleção de programa pela grade local, banner fora do container animado, nivelamento PCM RMS comum, Smart Break sem bloqueio por relógio indisponível, grade sobreposta, histórico quadrado com anúncio a cada cinco faixas, teclado de busca interno, curtida de vídeo e selo de canal. Smart Sync automático desde splash; sem garantia de alinhamento para stream sem relógio ou metadados. CI e testes físicos pendentes. Nenhuma alteração de dados ou backend.

## 27/11/2026 — Nexo TV 0.1.18 (PR #327)

Base a25b5a5, build 0.1.17 aprovado. Home: ocultar programa, patrocinador, interatividade e degradê durante background ads; animar banner e escurecer interatividade. Pre-roll: botão pular ao lado da publicidade com seta. Smart Break: arte fornecida pelo usuário empacotada em WebP; popup com texto à direita e QR deslizante; contador e encerramento usam music_start_time e music_current_duration do House Mix via API existente (sem inventar horário quando ausente). Teste de build e TV pendentes; sem alterações no HMD/HMO/Supabase/WebView.

## 27/11/2026 — Nexo TV 0.1.19 (PR #327)

A função public-player-data em produção omitia music_current_duration do objeto musicData apesar do valor existir no banco. Corrigida em produção (v6) preservando JWT, consultas e demais contratos; mantido o mesmo campo no GitHub com fallback legado. No Smart Break: controles no canto superior esquerdo, contador no direito com indicação --:-- se dados ausentes, botão Voltar menor e recuado, CTA no rodapé, QR sem botão adicional e foco mantido no CTA ao alternar. Build e teste físico pendentes.

### Complemento 0.1.19 — mesma PR

Removido FocusRequester.Cancel experimental que bloqueava a compilação Kotlin. Smart Break mantém o container entre criativos, fade de entrada/saída de 500 ms (TextureView para vídeo), animação dos controles e QR de campanha com saída à direita e entrada sequencial a cada troca, inclusive URL repetida. Ao sair, publicidade pausa e áudio é silenciado imediatamente; CTA comercial permanece focável, sem QR adicional focável. Build e TV pendentes.

## 27/11/2026 — Nexo TV 0.1.20 (PR #327)

Base f1f4550, 0.1.19 instalada e contador real observado na TV. Ajustes: launcher dedicado 1280×720 sem fallback quadrado no ícone principal, mantendo artes 320×180 empacotadas como banners alternativos; selo voltamos em com progresso circular; QR publicitário fixo maior, sem foco/ampliação; retrato ancorado à base no detalhe de programa; loading apenas no botão acionado e rotação no draw; mini-player com ícones flat proporcionais e área reservada; CEP e Google compactos; coração vetorial; pré-carga de dez capas em lotes de dois, Splash limitado a oito segundos adicionais e cache de histórico; Smart Break elegível tem prioridade sobre pre-roll ao entrar nos canais. Não alterados IDs/assinatura, HMD/HMO, Supabase ou WebView. Build e teste físico pendentes; launcher do Fire OS pode usar cache próprio, e capas externas dependem da disponibilidade dos catálogos. Não há benchmark físico nesta sessão.

## 27/11/2026 — Nexo TV 0.1.21 (PR #327)

Base 43f4b92, v0.1.20 com CI aprovado. Smart Break nos canais de áudio e vídeo passa a utilizar exclusivamente o placement smart_break_video, inclusive na entrada direta; sem vídeo elegível, permanece a regra normal de pre-roll. Selo voltamos em com largura fixa de 330u, tempo em área fixa e progresso circular preservado. QR de campanha selecionável por D-pad com contorno branco e tamanho fixo, sem ampliação; mantém o foco entre criativos com link e volta ao botão Smart Break quando não há link. Saída pela direita em 550ms e entrada em 700ms após a saída, com easing suave. QR comercial do popup e pre-roll inalterados. Sem mudanças de banco, HMD/HMO, assinatura ou IDs. CI e validação física pendentes.

## 27/11/2026 — Nexo TV 0.1.22 (PR #327)

Base 1341fe7 (0.1.21, CI aprovado). Interatividade: filtrar mídia das campanhas já carregadas por programa/período, mapear letra/chat/enquete/tempo e batalha (mesmo formato poll_ads usado no OTT legado), reservar rodapé proporcional 600×240 quando há mídia, rotacionar a cada 5 min sem consultas adicionais, QR opcional para links clicáveis; batalha alinhada à direita no mesmo painel de 470u, duas opções empilhadas com foto e informações; previsão com respiro, temperatura destacada e chuva/umidade separadas. Home Background Ads: círculo no canto inferior esquerdo usa relógio monotônico e mesma duração de 10 s da exibição existente. Sem alterações HMD/HMO, Supabase, PR #330 ou categorias Smart Break. Testes unitários adicionados. CI e validação física pendentes; sem acesso à TV ou arquivos locais do usuário.

## 27/11/2026 — Nexo TV 0.1.23 (PR #327)

Base 55b4e75 (CI 0.1.22 aprovado). Smart Break Música: foto, título, artista e QR opcional juntos no mesmo box inferior direito, animação por criativo. Avatar Home/áudio/vídeo usa identidade Google (avatar_url/picture) com fallback; perfis autenticados conforme estrutura do OttProfiles (linhas alinhadas, Sair compacto junto ao Editar, círculo +, sem seta na seleção). Criação/edição/exclusão de subperfis usa tabela existente player_listener_profiles, JWT próprio, atualização otimista e erro explícito se servidor negar. Perfil principal edita nome e usa foto Google, sem alterar dados de autenticação. Sem alterações HMO/HMD/WebView ou schema. API public-player-ads aditiva da PR #330 necessária; publicação e verificação registradas separadamente. CI e validação física pendentes; referência WebView consultada pelo código/CSS, não executada nesta sessão. Testes de parsing adicionados.

## 27/11/2026 — Nexo TV 0.1.24 (PR #327)

Base dd48647, v0.1.23 CI aprovado e foto/Smart Break testados pelo usuário. Smart Break QR sem legenda, maior e anel afastado em foco/hover; avatar dos canais com anel circular externo; banners de interatividade em proporção 600:240, margem inferior reduzida e cantos comuns, chat sem rodapé publicitário com mídia intercalada a cada oito mensagens e rodízio das campanhas elegíveis; separador da letra; enquete/batalha sem conteúdo com ícones e texto do WebView; previsão com dias em português e DD/MM, peso 300, selo escuro, lista navegável e foco; batalha com capas empilhadas e porcentagens reais atualizadas da resposta do voto. Sem alterações HMD/HMO, Supabase ou WebView. Testes adicionados, build e validação física pendentes.

## 27/11/2026 — Nexo TV 0.1.25 (PR #327)

Base f7a5c32. Chat Ads passivo; chat do celular por rádio, visitante via sessão anônima Supabase (requer habilitação/configuração de produção), sem exigir QR de usuário logado; QR comercial com descrição/preço/CTA; foco neutro Smart Break e Background Ads; margens e histórico; perfis e pré-buffer silencioso; selo pre-roll fixo e animação; grade; Mosaico dinâmico com seleção de áudio e players liberados ao sair, limite adaptativo 360p (dependente do stream), links YouTube não são streams Media3 diretos. Sem alterações destrutivas. Validação física, deploy pairing e configuração visitante pendentes.

## 27/11/2026 — Nexo TV 0.1.26 (PR #327)

Base ef166ac, APK 0.1.25 CI aprovado e preservado. Performance: cache local do bootstrap/histórico, preparação de áudio limitada a 3s sem bloquear por capas, aquecimento progressivo, LoadControl por capacidade do aparelho, watchdog de reprodução contínuo, grade com janela de renderização, Mosaico limitado por memória e suspenso em background, diagnóstico pelo Menu 3 vezes. Smart Realtime experimental: sinal público já existente music-live-sync somente desperta leitura HTTP, nunca substitui a fonte oficial; três mudanças confirmadas antes de intervalo de 10s, 2s durante BREAK/final de faixa, perda de conexão, divergência ou modo manual. Nenhuma mudança no schema, HMD ou HMO. O canal existente pode não ser publicado por todas as rotinas; se não houver evidência, não reduz leitura. Metas físicas, latência, precisão ADS e economia real ainda não medidas. CI pendente.


## 30/11/2026 — Pareamento mobile (HMO)
Base ef2eea8. Identidade validada pelo proprietário retornado da API; aceita homeAccent legado, usa logo local somente para emissora conhecida e proprietário correspondente, falha de imagem não bloqueia login. Testes adicionados; CI e teste físico pendentes. Sem acesso ao ambiente local ou resposta real da API; nenhuma mudança de APK, schema ou HMD. Marcador [hmo-only] impede release desktop automático quando presente no commit de merge.

## 30/11/2026 — House Mix e Nexo Player, PR #345

Base fdfd437, branch `fix/housemix-13-ajustes-20261130`. Alterações locais em `ProgramaExpressInline.tsx`, `InfoMusicSection.tsx`, `missingCuriosities.ts`, `MusicaNoAr.tsx` e `Dashboard.tsx`. O editor preserva o campo fixo entre mudanças de estado. O catálogo de curiosidades usa paginação. Música no Ar tem controle de restauração quadrado com horários da leitura local e do envio ao Supabase.

Os dois testes de `ProgramaExpressArquivo.test.tsx` passaram após a correção da reidratação. O Supabase configurado retornou zero registros em `infomusic` e zero cenários para o proprietário da Positiva. A origem do catálogo histórico ainda precisa ser localizada. A URL do podcast fixada no player é `https://youtu.be/uPeZ68nIPUY`. A recuperação dos dados, a validação do HMD em Windows, do vMix e do Player em Fire TV, e os demais itens da solicitação seguem pendentes. Nenhuma alteração de dados ou envio à PR.

Verificações locais com as alterações: Vitest, 177 testes em 48 arquivos, build Vite e `tsgo -p tsconfig.app.json --noEmit` passaram. `tsc -b` apontou erros de tipagem de jsdom e DOM no plugin Vite `localSponsorXml.ts`. Os dois testes de credenciais offline passaram. A suíte de scripts Desktop teve 29 sucessos e três falhas em `local-api-host.test.cjs` no Linux, onde o host se desativa antes de alcançar as rotas exclusivas de Windows. O painel administrativo contém 17 entradas de referência no código, sem evidência de que representem os cadastros históricos pedidos.

### Retomada em 30/11/2026

As alterações locais anteriores foram preservadas. A recuperação histórica foi adiada a pedido do usuário. Esta rodada usou apenas fixtures e código local. Bloqueios de música passam por fila local com reenvio idempotente. A preferência de sessão define o armazenamento do dashboard. O feed de ADS inclui Venda e Link por música/artista, consumidos no player web/OTT. Os botões de vídeo e o Mosaico web/OTT usam a lista de canais e o cadastro da Positiva oferece preenchimento do Canal 2. Os identificadores sintéticos da geração antiga da Positiva são filtrados na listagem, sem exclusão. O retorno vMix conserva o preview fixo e oferece tela cheia no cabeçalho. O Roteiro solicita cache local da imagem importada, reutilizando a conversão existente do HMD.

Continuam pendentes o provisionamento efetivo do Canal 2 em ambiente de teste, o ADS Produto no cliente Fire TV nativo e a validação integrada com Windows, Locutor, vMix, TV e XML Broadcast. Nenhuma publicação, merge, alteração de dados de produção ou envio à PR nesta rodada.

A rodada final com endpoint fictício passou no Vitest, no build Vite e na verificação de tipos da aplicação. Os 32 testes Desktop e os dois testes de credenciais offline passaram. Os dois testes de seleção de ADS Produto passaram em execução separada. O teste do host local agora simula Windows para exercer as mesmas asserções no Linux.

### Consolidação para a PR #345

O Fire TV nativo consome o mesmo feed de ADS Produto por música, artista e programa. A curiosidade automática fica associada à faixa com validade para o XML Broadcast. O envio manual faz atualização parcial das configurações da emissora. O workflow Windows empacota os dois instaladores com dados de teste e confere o manifesto e o blockmap do Locutor. O workflow Android compila os dois flavors e inclui o teste de seleção do ADS Produto.

A conferência física em Windows, vMix e Fire TV fica registrada como pendente. O Canal 2 pode ser preparado no cadastro existente, sem alteração de dados de produção nesta entrega. A recuperação histórica está fora deste pacote.

Antes do envio, a suíte web passou com 182 testes, os testes de Desktop e credenciais offline passaram com 34 casos, e o build Vite e a verificação de tipos da aplicação passaram com endpoint fictício.

## 30/11/2026 — Smart Sync V4 (branch independente)

Base local e main remota confirmadas em `812006ec2`. Branch `feature/smart-sync-v4`, independente da PR #345. Alterações no módulo nativo e na resposta aditiva de `public-player-data`. O playhead de cada canal autoriza título, capa, foto e Smart Break. Sem referência válida, o player mantém o último item confirmado e sinaliza a incerteza. O atraso medido é preservado por canal durante reconexões e atualizado com a próxima amostra válida. A resposta now_playing reutiliza a leitura existente para retornar relógio em milissegundos e foto. O payload completo mantém a atualização periódica e a compatibilidade com o endpoint anterior.

HLS com Program Date Time e posição relativa ao período fornece época de reprodução. ID3 e ICY correlacionam a faixa com o ponto em que o Media3 entrega o metadado. O primeiro bloco ICY é descartado para confirmação porque o Media3 o posiciona no início da leitura. Borda ao vivo, duração do buffer, hora da consulta e hora de chegada do XML, isoladamente, não identificam o conteúdo reproduzido. Smart Break exige tempo de início, duração e relógio de mídia para iniciar ou retomar a substituição.

Os 15 testes JVM isolados do motor, relógio e Smart Break passaram. A checagem Deno e os dois testes do now_playing com PostgREST simulado passaram, incluindo a contagem de uma leitura de configurações. Gradle 8.9 com JDK 17 compilou os APKs debug Positiva e Interativa e executou 37 testes por flavor, todos aprovados. Os identificadores dos APKs foram conferidos com aapt. A validação física foi autorizada para depois da abertura da PR. A rede do ambiente retornou HTTP 403 ao tentar acessar o endpoint público real. A validação em Fire TV e Android TV físicas, nos dois sinais reais e com medição de precisão e fluidez, segue pendente.

Após o merge da PR #345, a branch foi atualizada sobre a main em `ebcb974d0`. O conflito neste registro foi resolvido preservando as duas entradas. Os dois APKs debug foram recompilados e verificados com aapt. Passaram 38 testes por flavor, os dois testes Deno do endpoint simulado e a verificação TypeScript. A validação física ficou para depois da abertura da PR.

## 02/12/2026 — Início da paridade Nexo TV → Player Web

Referência funcional e visual: Nexo TV 0.1.37, PR #350, base 505cd9072da75e0b2ea0cd3e3f95597fd437e2da. Primeira rodada em branch isolada: restrições de visitante nos controles OTT e busca, convite de login, confirmação de retorno à tela de perfis (navegador não pode encerrar aba aberta pelo usuário), indicador circular de buffering, apresentação offline, selo de canal, remoção do botão + redundante. Não houve acesso à pasta Windows; nenhuma modificação de banco, APK ou publicação. Paridade completa, rotas diretas, Mosaico independente, animações e validação de navegador ainda não certificados. CI pendente.

### Segunda rodada consolidada — 02/12/2026

Mosaico incorporado à tela de vídeo OTT: a instância principal permanece montada, a secundária mantém sua instância ao expandir, limite de duas fontes, áudio escolhido, mensagens offline e selo de canal. Modo compacto com capa e troca animada; ajustes de navegação, pre-roll, splash estático, pareamento, placeholder de produto e backoff do vídeo. Implementação compartilhada, sem alteração de banco ou APK. Build e testes de navegador ainda não executados nesta rodada; paridade integral de Minha Rádio, recompensas por perfil e produtos Smart Break pendente de integração e evidência real.

### 02/12/2026 — Player Web (PR #351)

Referência consolidada: TV nativa 0.1.37 / PR #350. A Web deve acompanhar as evoluções da TV mantendo as adaptações para navegador. Migração reunida na mesma PR: Minha Rádio, abas por foco, amigos/solicitações reais, curtidas da conta, pontuação por perfil via RPC existente, histórico de oito músicas, produtos Smart Break com QR e imagem, budgets separados de pré-roll, bloqueios de catálogo por sessão e ajustes de foco. Sem mudança de schema, APK ou desktop. Build da rodada anterior (79b4a9e) aprovado; alterações seguintes requerem CI e validação funcional/visual em navegador antes do merge. Não se presume paridade integral por inspeção estática.

### Complemento de paridade Home e canais
Background Ads da Home segue o intervalo de 180s e duração de 10s da TV, com imagem preparada, contador e ocultação dos elementos sobrepostos; mini player indica intervalo, programa, play/pause e troca animada; indicador de buffering também na Home. Curtida no vídeo principal, selo de canal com largura animada e identificação de canal ativo por progresso. Sem alterações de APK, banco ou produção. Validação dos checks e do comportamento real necessária.


## 03/12/2026 — Preparação backend Nexo V32 (0.1.62)
Base remota main 41419aaf0; V32 local não está disponível para inspeção neste ambiente. Não alterados arquivos da TV, nem a pasta Windows. Migration aditiva 20261203191705_nexo_v32_backend_readiness aplicada em produção: coluna placement em nexo_smart_events, índice do chat, avatar do autor autenticado nas novas mensagens, pontos da conta principal derivados das curtidas ativas e demais eventos, analytics TV/Web/mobile e agrupamento por placement com autorização por titular/subusuário ativo. Sem alterações nos registros existentes; 84 mensagens, 146 eventos de pontos e 0 eventos de analytics antes e depois. Consultas SQL de leitura com identidade existente retornaram arrays Top10/chat/ranking/report e pontos; lote vazio aceito. Não inseridos dados fictícios. Código: publicação da duração em segundos e zero explícito quando ausente; endpoints YouTube com cache de memória limitado, timeout e API oficial quando configurada; fallback RSS/consulta legado sem garantia de incorporação. Cache persistente já existente permanece usado pelos clientes. Não certificado cache persistente invalidado entre dispositivos, perfil de likes por subperfil, progresso On Demand, envio real de analytics ou sincronização em V32; testes de build/edge e físicos pendentes. Nenhum merge/deploy HMO/HMD; apenas infraestrutura Supabase explicitamente solicitada.

Complemento 03/12/2026: migration 20261203192337_nexo_v32_cache_vote_points_consistency aplicada: reaproveita music_likes_youtube_cache com RPC de leitura da própria conta e índices; retorno de recompensas/total legado alinhado à pontuação principal; desfazer voto ativo recalcula os percentuais da batalha sob lock e só remove voto do próprio solicitante; novos vínculos de amizade devem pertencer à mesma rádio. Nenhuma execução de DELETE/UPDATE de votos na migration (apenas corpo da operação solicitada pelo ouvinte). youtube-search usa cache persistente existente e TTL, invalidação por invalidVideoIds; key oficial depende de configuração. now_playing normaliza epoch legado e não consulta XML externo para um BREAK conhecido sem capa. watch_history existe, mas não tem posição por vídeo/perfil: não inventado novo contrato sem V32 local. CI primeira rodada aprovado; segunda rodada exige nova validação. Playlist publicada v1. PR #356 em rascunho, sem merge.

## 03/12/2026 — Sincronização local para HMO e HMD

Base oficial em `main` no commit `41419aaf09f6a4d7073d7371da8de16f5d7cf32b`, confirmado diretamente no GitHub. A branch `feature/nexo-player-multiplataforma` permaneceu em `4281a8bb0`. Os sete stashes conservaram os IDs originais, e a checagem de conectividade Git passou. Foram recuperados oito arquivos rastreados ausentes. O `index.lock` vazio e sem processo usando-o foi renomeado dentro de `.git`. O hash de `.env` permaneceu igual. Nenhuma mudança funcional no código.

Dependências diretas verificadas localmente. TypeScript, build Vite em `dist` e 23 testes focados em HMD, sincronização musical e orçamento de requisições passaram. O servidor Vite em `localhost:8080` entregou HTTP 200 para o HTML e para `/assets/index-ipCeYgeW.js`, ambos conferidos contra o build gerado. Nenhuma regressão detectada nesses testes. Validação interativa do HMO, execução do HMD instalado e validação física da Fire TV seguem pendentes. A origem dos bloqueios anteriores nos diretórios de cache não pôde ser determinada.


## House Mix — lote local 03/12/2026
- Base: 41419aaf09f6a4d7073d7371da8de16f5d7cf32b. Aplicado somente na pasta oficial; sem commit/push/deploy/migration remota.
- Arquivos: src/components/HouseMixHeader.tsx, src/components/MusicaNoAr.tsx, src/components/ProgramaExpressInline.tsx, src/components/InfoMusicSection.tsx, src/components/ConfiguracoesPage.tsx, src/components/AdsPage.tsx, src/components/Dashboard.tsx, src/components/TestemunhaisPage.tsx, src/components/PromocoesPage.tsx, src/components/VmixPage.tsx, src/components/RelatoriosPage.tsx, src/lib/roteiroPng.ts, src/lib/vmixInteractionAudit.ts, src/components/InteractionVotesReport.tsx.
- Alterações: versão, conversão PNG, alerta de imagem, remoção da transcrição, bloqueio de termos, configuração de player, ADS, editores, auditoria vMix e relatórios de votos.
- Pendente: validação funcional em HMO/HMD, CORS de sites externos, migração de vMix e RPC de relatórios (minuta no ZIP), RLS de subusuários e filtro de programa sem vínculo explícito. Nenhum teste físico aprovado.
- TypeScript/build: verificar resultado do BAT.

- Validação local: TypeScript e build Vite passaram nesta execução do BAT. Testes de comportamento ainda pendentes.


## House Mix — lote 2 local (03/12/2026)
- Itens 11–23: ajustes no roteiro, bloqueios, histórico, player, logos, cenários e vMix.
- Banco/Edge Functions: minuta separada, não aplicada; não publicar antes dos testes.
- Interativa: seis cenários estavam ocultos por vínculos inativos/ausentes. Dados preservados.
- Testar localmente e manter pasta única.


## 04/12/2026 — House Mix: integracoes sociais locais
Base local 41419aaf. Corrigida a inferencia TypeScript do Map no relatorio vMix (TS2769). Preservados os lotes HMO/HMD de 03/12 e todos os arquivos TV. Novo modulo Instagram Unified Login, YouTube, WhatsApp e Google Agenda na grade; fila e migrations aditivas. Aplicador verificou sintaxe, TypeScript e build Vite no PC. Nenhuma migration, push, deploy ou chamada de publicacao externa executada. CI Deno, banco isolado, callback real, OAuth, posts, lives, webhook e HMD instalado ainda precisam de validacao.


## 04/12/2026 — House Mix: complemento dos lotes de 03/12
Base 41419aaf. Journal offline por emissora, leitura do historico local, migrations de relatorios e replay, proxy de imagem restrito ao Mais Goias. Preservados arquivos TV e integracoes sociais. Aplicador verificou TypeScript e build Vite no PC. Banco isolado, Deno, HMD e funcionamento real pendentes. Nenhuma migration, deploy ou push executado.

## 04/12/2026 — Validação do push consolidado House Mix

Base local 41419aaf, main remota 455605803 com a PR #356 confirmada como mesclada. Backup de 81 arquivos locais conferido byte a byte em `backup-housemix-20261204-pre-push.tar`. Backup de dist e sitemap em `backup-housemix-20261204-build.tar`, restaurado e conferido após a validação. Único arquivo fonte de trabalho editado nesta tarefa: NEXO_CONTINUIDADE.md, com este registro.

As duas migrations da PR #356 e os arquivos compartilhados de backend coincidem com o remoto. Em MusicaNoAr, o lote local mantém os dois campos de duração da PR #356 e acrescenta zero explícito para exceções. O lote local de useGlobalMusicSync troca o polling após conclusão com backoff por setInterval e deixa de escutar o evento track_change que MusicaNoAr ainda publica. A consolidação foi interrompida porque esse conflito de comportamento afeta a sincronização compartilhada e não teve validação funcional segura.

TypeScript, build Vite, 186 testes Vitest e 31 testes Node passaram no estado local. Validação funcional da sincronização HMO/HMD e Fire TV, Deno e checks remotos pendentes. Sem commit, push, PR nova, merge, deploy ou acesso ao banco de produção.

## 04/12/2026 — Consolidação House Mix Desktop e Online

Base de publicação 455605803, com a PR #356. Integração em useGlobalMusicSync.ts e musicSyncPolling.ts com polling após conclusão, backoff, broadcast de track_change, leitura nativa offline, retomada do journal e proteção de duração, bloqueios e curiosidade. O teste de regressão em useGlobalMusicSync.test.ts entrou no workflow build-check.yml. Compatibilidade de tipo Web Crypto ajustada em whatsapp-credentials.ts. Arquivos locais do aplicativo TV e snapshots operacionais XML preservados fora da branch.

TypeScript, build em dist, 189 testes Vitest, 43 testes Node e 7 testes Deno aprovados. Deno verificou também os tipos das funções Edge dos workflows. A porta 8080 respondeu com o servidor de desenvolvimento existente. Distribuição e comportamento da Fire TV pendentes. LAN entre máquinas e migrações em PostgreSQL isolado pendentes. A unicidade legada por música, artista e dia precisa ser validada antes de publicar o replay de execuções repetidas. Nenhuma migração, deploy ou acesso ao banco de produção.


## 04/12/2026 — Link Bio (HMO/HMD)
Base f846d2ecae777fc19adb06e9f2831b8cd96aba74. Correção geral de imagens usando mapeamento autêntico existente, formatos raster e caminhos locais; fallback de URL e retirada de arte indisponível, sem editar registros. Novos seletores de cor, preview e página pública compartilhados. Migration aditiva de quatro colunas, não aplicada em produção. Sem teste no PC por solicitação; CI e validação visual de produção pendentes. Nenhuma mudança TV, redes sociais ou dados de clientes.


## 04/12/2026 — Hotfix HMD: logo_url vazio no XML local
Base remota 7435448189a1ddb748d37a66b9acf12de853de01 (PR #359); não depende do piloto #360. Evidência: Interativa FM, Super Play, HONDA e logo_url vazio em logos.xml local. A localização genérica substituía cache miss por vazio, publicando antes de baixar a imagem; downloads antigos e outros escritores podiam repetir o problema. Agora logos.xml tem um único sincronizador, resolve PNG em cache ou baixa antes de publicar, rejeita URL vazia/não local, preserva o último arquivo e tenta recuperação isolada com backoff limitado. Preview e links não escrevem esse feed. Testes de cache hit/miss, erro e placeholder adicionados ao CI. Sem alteração em banco, Edge Functions, TV ou pasta Windows; não foi confirmado o endpoint real, o arquivo físico, nem a rotação em vMix. Checks e validação em HMD instalado pendentes.

Complemento do hotfix: usuário esclareceu que o rodízio deve ser local, a cada 7 segundos, somente PNGs baixados do programa FM vigente, e usar imgblanck.png transparente quando sem patrocinador. Substituído download do feed online por snapshot de programas/logos por emissora, cache local, seleção por relógio e rotação offline; atualiza snapshot no Realtime, reconexão, falha e repair de 15 minutos. Usa blank existente em cache ou materializa PNG transparente equivalente no disco se indisponível. Logos ainda não baixadas não são exibidas até confirmação do cache, com fallback transparente se nenhuma disponível. Testes em CI; sem validação no HMD físico. PR separada do Smart Sync #360.



## 04/12/2026 — Hotfix emergencial HMD: inicialização Realtime
Base remota 401dd1fdf389fefb9af3927958f85cbc634c1e95. O mini player e o hook global compartilhavam music-live-sync por emissora; adicionar postgres_changes após subscribe derrubava a página. Broadcast mantém o tópico público e passa a ter inscrição compartilhada com liberação por consumidor; alterações de banco usam o helper de canal com proprietário exclusivo. Falha de setup não impede o polling existente. Adicionados testes de regressão com canal reutilizado e falha de inscrição. Sem alterações de banco, dependências, TV nativa ou pasta Windows; PR direta solicitada pelo usuário. Validação CI e HMD físico pendentes.

Publicação confirmada no commit dcdda573e na PR #357, em rascunho. Checks vigentes da PR aprovados, incluindo o instalador Windows. O check de aceite inicial foi substituído por uma execução aprovada após ajustar a descrição da PR. Nenhum merge ou deploy.


## 04/12/2026 — Nexo TV V35 (0.1.68), Positiva
Base local V34.3/V35 conferida por SHA256. Gradle: saidas e cache de projeto isolados no NexoSDK apos falhas de acesso em BuildConfig e mergeResources no OneDrive. Smart Sync: HLS, marcadores ID3/ICY e estimativa calibrada pelo playhead; sem atraso fixo. Smart Break preservado. Build local e identidade APK validados pelo instalador. Motor JVM: 12 cenarios aprovados; teste fisico pendente. Sem push, deploy ou mudanca no Supabase.


## 04/12/2026 — Nexo TV V35 (0.1.68), Interativa
Base local V34.3/V35 conferida por SHA256. Gradle: saidas e cache de projeto isolados no NexoSDK apos falhas de acesso em BuildConfig e mergeResources no OneDrive. Smart Sync: HLS, marcadores ID3/ICY e estimativa calibrada pelo playhead; sem atraso fixo. Smart Break preservado. Build local e identidade APK validados pelo instalador. Motor JVM: 12 cenarios aprovados; teste fisico pendente. Sem push, deploy ou mudanca no Supabase.

## 04/12/2026 — Consolidação TV V35, Positiva e Interativa

Base 743544818, que contém o merge da PR #357 e os hotfixes posteriores. Escopo: módulo firetv/native-tv e seu workflow. Preservados os arquivos compartilhados, HMD/HMO e Supabase da base. O lote inclui Smart Sync, Smart Break, Smart Background, On Demand, chat, interatividade, navegação, perfis e recursos locais.

Compatibilidade: Smart Sync conserva a referência HLS durante saltos inválidos, reaproveita a medição anterior no reconnect e distingue estimativa de confirmação. Dois testes novos exercitam marcadores antigos e calibração. Teste de chat alinhado à cadência local V35 de sete mensagens, incluindo rotação por ordinal. CI deriva a versão do Gradle e confere código, nome e pacote de cada APK.

Gradle assemble e 42 testes JVM por emissora aprovados. Validada a identidade 69 / 0.1.68-native-preview, arte Leanback e assinatura dos dois APKs locais. Saídas, cache de projeto e cache Kotlin em D:/NexoSDK, usando NEXO_TV_BUILD_DIR, --project-cache-dir e -Pkotlin.project.persistent.dir. Fire TV consultada via ADB somente para identidade da versão instalada anteriormente. Navegação, reprodução, sincronia audível e aceite visual dos novos APKs no aparelho pendentes. Nenhuma instalação, deploy, merge ou alteração no Supabase.


## 04/12/2026 — Smart Sync House Mix orientado a eventos (piloto)
Base remota 7435448189a1ddb748d37a66b9acf12de853de01; sem acesso à pasta Windows. Branch isolada de revisão, piloto explicitamente opt-in (VITE_HOUSEMIX_SMART_SYNC_PILOT=true). Coordenador de revisões por emissora/módulo com uma leitura compacta compartilhada, revalidação independente do Broadcast, deduplicação, confirmação por consumidor, recuperação offline e processamento paralelo por módulo. Integração experimental com XMLs HMD e editor de cenários HMO/HMD; mantém os mecanismos atuais, inclusive Música no Ar, Roteiro e leitura local. XMLs por arquivo serializados, download antigo não pode substituir revisão mais nova nessa fila. SQL candidato em docs/sql, fora de migrations automáticas; não aplicado nem validado em Postgres. Sem mudança de produção, release, LAN ou app TV. A confirmação abrange estado atual no consumidor, não garante replay de cada evento intermediário nem confirma todos os assets de roteiro/música. CI, RLS, carga, isolamento de emissoras, falhas silenciosas, transição offline e testes com vMix/2 HMDs reais pendentes. Só retirar polling legado após evidência de confiabilidade e medição de consumo.


Integração com main após PR #362: produtor exclusivo de logos.xml preservado, sem downloads do feed online na rotina de XMLs. O rodízio local de 7 segundos continua independente do piloto; a confirmação persistente do snapshot de logos ainda requer homologação. Preservados os registros da TV V35. Sem ativação do piloto, merge em main ou alteração do banco. Checks combinados pendentes.


## 04/12/2026 — HMO/HMD: ajustes de integrações (parcial)
Alterações remotas autorizadas: botão Google Agenda azul, contas Instagram/YouTube na aba Configurações e contraste, timeout e tratamento de abertura do Embedded Signup WhatsApp. Sem acesso ao PC local, sem testes executados e sem alteração de produção. Pendências: relatórios vMix, Enquetes e Batalha Musical (migrations, permissões e dados reais), Broadcast A Seguir/Daqui a Pouco (antecedência e duração por emissora, Edge Function/XML), publicação e validação de integrações sociais/WhatsApp. Não considerar resolvido nem fazer merge antes de completar e validar. Nenhuma alteração TV.


## 05/12/2026 — House Mix parte 1
Base remota 43a21d059; alterações autorizadas em branch de revisão, sem acesso ao diretório Windows. Histórico completo de músicas paginado com atualização incremental, regras de bloqueio paginadas e atualizadas ao abrir, identificação Google e desvinculação pelo endpoint existente, ajuste visual de logo e criação de cenário web pelo cabeçalho. Sem migrations, exclusão de dados de produção, merge ou deploy. CI e testes reais HMO/HMD pendentes; recuperação de histórico não registrado anteriormente não é garantida. A edição em massa de bloqueios permanece aditiva para preservar regras existentes.


## 05/12/2026 — House Mix parte 2 (parcial, rascunho)
Base main após PR #364. Sem acesso ao PC Windows. Interface de seis cores, merge seguro das chaves por emissora, mapeamento das cores no resolvedor web e atualização Realtime quando autorizada. Botões sociais permitem tentativa de autorização e exibem erro; orientação WhatsApp oficial. Pendente: publicação protegida das funções sociais e migrations após backup, credenciais e homologação Meta/Google, QR oficial quando elegível, aplicação completa de cores nos componentes Web e TV nativa, testes físicos e CI. Não fazer merge antes de concluir. Sem alteração de produção.


## 05/12/2026 — Correções funcionais pendentes (após #365)
Produção consultada: 95 tabelas públicas, 18 termos (16 Positiva, 2 outra emissora), coluna legada vazia em todas as contas, 125 enquetes/12 votos e 355 batalhas/2 votos. Ausentes tabela vMix, RPC de relatórios e tabelas/funções sociais. Corrigidas fontes de bloqueio e titular, teste de deduplicação, reenvio da fila vMix e leitura de operadores, política de leitura por titular e publicação Realtime na migration ainda não aplicada. Workflow protegido inclui migrations sociais e de relatórios; diagnóstico de configuração OAuth sem segredos. Sem acesso ao PC local ou backup verificável. Não houve execução de migration, publicação de produção, teste físico ou autorização OAuth. QR WhatsApp e termos antigos não persistidos ainda não comprovados. Não considerar concluído antes de homologação.


## 05/12/2026 — Lote após #366
Base remota 7be09a6a; sem acesso ao PC Windows. Ajustes: confirmação padrão Agenda, remoção da seção duplicada do Player, limite de 43 grafemas nas respostas, votação ativa e últimas 20 linhas no relatório sem exclusão de dados, contraste, timeout WhatsApp, diagnóstico OAuth e separadores das palavras bloqueadas. URLs OAuth precisam de autorização nos consoles externos (Meta e Google); não há acesso administrativo a esses consoles. Termos que nunca foram persistidos não podem ser recuperados do banco; ainda não foi demonstrada a lista completa no dispositivo. Testes de CI e operação real pendentes. Não considerar integrações homologadas.


## 06/12/2026 — HMO/HMD: PNG, bloqueadas e preview de cores (local)
Base 4790358d0d7e5f53a6be198e499fd58aad450052. Ajustes em ProgramaExpressInline, roteiroPng, proxy e função roteiro-image, InfoMusicSection, musicExceptions, ConfiguracoesPage e mockup/cores do Player. Verificações locais: TypeScript, regressões independentes PNG e testes Vitest de bloqueadas/PNG aprovados pelo instalador. Correção de compatibilidade: AbortController com temporizador próprio substitui AbortSignal.timeout, que não existe no jsdom do Windows. Build completo e validação visual/vMix/HMD ainda pendentes; proxy remoto alterado apenas no código local, sem publicação. Não houve migração nem edição de registros durante os testes.


## 06/12/2026 — HMO/HMD lote 2
Base 4790358d0d7e5f53a6be198e499fd58aad450052 com V3 validada. Caminho PNG por emissora, conversor remoto WASM (não publicado), limpeza temporária preparada mas não agendada, Worker PDF da versão instalada, importação Excel confirmada, proteção de observações repetidas e dedup de histórico legado. Testes locais do instalador: tipos e Vitest. Validação real do Supabase, fontes de notícias, vMix, formatos além dos decodificados pelo navegador e teste visual pendentes. Não executada alteração no banco.


## 06/12/2026 — HMO/HMD lote 3
Ajustes locais: máscara de logo, prévias de componentes web, cenário contínuo, catálogo completo, importação com confirmação progressiva, descoberta de audiência. Produção consultada em modo leitura: infomusic sem RLS de escrita, catálogo compartilhado ausente, amostras zeradas, cron ativo. Migração de autoridade existente e funções de audiência dependem de publicação e validação.


## 2026-12-06 — House Mix Lote 05
- Base main 4790358d0; correções locais incrementais sobre Lote 04.
- Preview: proteção do estado comercial nulo, confirmação dos componentes reais; teste visual integral pendente.
- Cenários: fundo único na prévia e longhands CSS estáveis por TV na saída.
- Relatórios: seção de encerradas sempre visível, limite 30, sem apagar votos.
- Curiosidades e audiência: RLS e coletor de produção diagnosticados; backend não publicado, conforme fluxo local.
- Instalador executa preflight, TypeScript e testes Vitest antes de confirmar. Consultar docs/housemix-lote05-backend.md.


## 2026-12-06 — Lote 06
- Ajustes Locutor, migration RLS já aplicada, audiência ainda sem confirmação de amostras. Veja docs/housemix-lote06.md.


## 2026-12-06 — Lote 07
- Restaurar XML antes de alterar o modo; manter apenas um leitor; não confundir falha de cloud com leitura física. Layout do toolbar versão 01; fluxo de Perfis Web; locutor por emissora. Veja docs/housemix-lote07.md.


## 2026-12-06 — Lote 08
- Login Google Web direto; preservar pareamento TV; camadas de cenário em JSON e renderizador compartilhado; nunca confundir audiência indisponível com zero. Veja docs/housemix-lote08.md.


## 2026-12-06 — Lote 09
- Ranking de curtidas por emissora; chat web direto; presets e animações de cenário; sincronização Locutor por eventos sem atraso programado. Veja docs/housemix-lote09.md.


## 2026-12-06 — Lote 10
- Locutor: entrada e instalador independentes; login real e escopo por emissora. Ranking: carregamento e contraste explícito, canal privado por eventos, sem polling. Ver docs/housemix-lote10.md.


## 06/12/2026 — Consolidação House Mix, Lotes 01 a 10

Base local e GitHub main 4790358d0. A PR #368 inclui HMO, HMD, Locutor independente, Player Web compartilhado, testes, workflows Windows e backend Supabase. Os nove stashes foram preservados. XMLs de runtime e backups .tar ficaram fora do commit.
TypeScript, 240 testes Vitest, 37 testes Node e builds Vite do HMO, HMD e Locutor aprovados. O workflow Deno cobre cinco funções Edge dos lotes, validadas após corrigir o tipo da saída PNG. Homologação do login com duas emissoras, coexistência Windows e validação física de HMD/vMix/Fire TV pendentes.
Supabase consultado somente em leitura. As duas migrations do Lote 06 e a migration 20261206175226 constam no histórico de produção. A migration do ranking foi recuperada pelo mesmo número e nome. A migration 20261206182429 do Locutor foi validada junto à do ranking em Postgres em memória, incluindo isolamento do ranking e eventos com payload vazio. A migration do Locutor e as funções Edge aguardam publicação protegida e homologação. O histórico de votações permanece em minuta. Nenhum deploy, reaplicação ou merge.


## 06/12/2026 — Lote 11 exclusivo Locutor
Base remota c60ee30e. Login compartilhado com HMD, contraste explícito, botão de senha, sessão validada por titular, configurações no cabeçalho e inicialização Windows via preload mínimo isolado. Chat usa dados existentes da mensagem e perfil vinculado por ID e emissora, sujeito às permissões existentes; avatar padrão quando ausente. Verificação Authenticode também no executável do Locutor quando certificado configurado. Não houve compra de certificado, alteração de banco ou teste em Windows neste ambiente. Validar CI e homologar duas emissoras, login, logout, reinício Windows, chat e reputação SmartScreen. Não considerar alerta eliminado sem teste real.

## 06/12/2026 — Lote 12 HMO/HMD (rascunho)
Base remota afe8748058190bf041d474366536aa1657d15ced; acesso apenas ao GitHub. Remoção de infos_canto no XML, redirecionamento Automation, correção de alerta Banner L e texto de atualização, data do asset Locutor. Revisões por emissora incluem as três chaves da curiosidade manual; migration versionada candidata, sem reintroduzir user_settings na publicação de Postgres Changes. Intervalo de reconciliação de revisões de 15 min, eventos continuam imediatos. Caminhos legados preservados até medir entrega/consumo. Não aplicado no Supabase, não testado no Windows, sem garantia de sincronização de todos os módulos até homologação; revisar SQL/RLS, CI, duas contas e dois HMDs, expiração, reconexão, LAN e latência antes de merge. Sem acesso à pasta local.


## 07/12/2026 — Roteiro, bloqueio de imagens PNG

Base remota 9ceb764 (PR #373 mergeada). Logs Supabase às 07:29 BRT confirmaram OPTIONS HTTP 404 em roteiro-image e roteiro-smart-png, ausentes da produção. Ambas publicadas diretamente no projeto oficial e verificadas ACTIVE v1, com autenticação interna requireUser preservada. Nova PR separa falhas de imagem do salvamento: texto e URL original persistidos, XML recebe somente imagens preparadas e aviso de pendência, reabertura restaura o link para tentar novamente. Workflow verifica preflight em produção e teste de regressão adicionado. CI e validação autenticada real pendentes; sem mudanças de schema/dados existentes ou TV. PC local não acessível.


## 07/12/2026 — Incidente selo HMO → HMD

Base remota a5b8741. Produção consultada diretamente: migration 20261206213000 ausente, tabela de revisões ausente, trigger de programas ausente e programas fora da publicação supabase_realtime. RLS de programas ativa com tenant_owner_programas. Aplicada migration aditiva housemix_restore_programas_realtime, versão real 20261207105059; consulta posterior confirmou programas na publicação. A PR registra essa migration e reconcilia snapshot local na reconexão. Não houve alteração de registros nem de políticas. A migration ampla de revisões ainda exige homologação isolada; não aplicada. Sem acesso ao HMD físico; entrega de evento, download de selo e XML local ainda não validados na rádio.


## 07/12/2026 — Implantação controlada das revisões por eventos

Base e595cb9. PR #375 mergeada; programas_realtime restaurado em produção anteriormente. Esta PR adiciona validação isolada da migration 20261206213000 com 13 gatilhos, políticas e nove domínios; verificação de catálogo em transação e workflow protegido de publicação, restrito à main e à confirmação de backup/revisão. Reduz recuperação de revisões críticas para 60s, sem substituir eventos imediatos. A migration geral ainda NÃO está aplicada nem homologada. O transporte real Supabase e o HMD físico não são substituídos pelo fixture PostgreSQL. Não declarar implantação concluída até confirmar execução de produção e entrega real entre duas estações da mesma emissora.


## 07/12/2026 — Falha recorrente de deploy Hostinger

Run 47835434994 da PR #376 falhou antes de publicar index.html: 249 reenvios individuais, 503 falhas de validação, worker PDF .mjs servido text/plain mesmo após retries. FTP SIZE não comprova disponibilidade pública. Correção: worker PDF emitido .js e MIME .mjs explícito, reparação em lote com até três sessões FTP, validação canônica de MIME/hash preservada, testes do publicador e artefato no CI obrigatório. Não deletar releases anteriores. Produção ainda não validada; exigir deploy público e SHA correto. Sem alterações no banco nesta PR. A migration 20261206213000 foi aplicada separadamente em produção, 13 gatilhos confirmados; homologação operacional ainda pendente.


## 07/12/2026 — Smart Corte (rascunho)
Base remota f6f23a5; importação por link no editor existente, IPC restrito ao renderer confiável, corte parcial com fallback completo, conversão H264/AAC, arquivos temporários e limite de 10 minutos/150 MB. Requer yt-dlp, FFmpeg e Deno no PATH; provisionamento automático, cache persistente, cancelamento e ponte HMO navegador ainda pendentes. Sem acesso ao Windows local ou execução de testes neste ambiente; não homologado. Sem alterações de banco ou TV.


## 07/12/2026 — Sete solicitações consolidadas HMO/HMD
Base remota 4bfd19e8; #378 mergeada. Header já não tinha texto 00:30 na main e main.cjs desativa autoInstallOnAppQuit; removido helper obsoleto de agendamento, teste impede regressão. Smart Corte: progresso real quando o processo informa percentual, estado indeterminado quando não informa, duração real, frame preservado durante seek, I/O e intervalo de exportação. Ouvintes: consulta produção confirmou dois perfis verificados do usuário e nenhum CRM correspondente; RLS impede gravação cross-tenant pelo Player, código anterior ignorava erro. Migration candidata com trigger/recuperação, sem apagar dados, preserva campos existentes; requer aplicação/validação pós-merge. Espectro: função public-cenario-data em produção v9 não contém audioStreamUrl; versão GitHub contém campo, workflow publica e cliente trata HLS, bloqueio e camada. Banner L: filtra inativos, não alerta quando cache válido, aguarda segunda falha. ADS: interface unificada, persistência compatível com quatro placements existentes; legado distinto preservado até substituição explícita. CI/Windows, Edge Function e migration de produção, teste de áudio/CORS e teste real do editor/ouvintes/ADS pendentes. Sem acesso PC local. Não considerar concluído antes da validação.

Revisão adicional: identidade CRM vinculada somente pelo e-mail verificado do Auth, sem anexar registros sem e-mail por CPF/telefone autodeclarados; registros ambíguos são preservados. CI isolado verifica backfill, identidade, origem e preservação. Cliente mantém compatibilidade transitória com schema anterior; cache só registra confirmação. Teste de expansão de Interatividade ADS adicionado. CI real pendente.

## 07/12/2026 — Recuperação local do Nexo Preview

Base local bafed598feb330f9e0201d6c2ca097482479463c, na branch consolidacao/housemix-lotes-01-10. O commit 42cd0f907 incluiu as referências obrigatórias ao LAB sem versionar a pasta. Recuperados os nove arquivos de execução de nexo-preview/lab da árvore de arquivos não rastreados de stash@{5} (969b7340df4c9bacf28f9807adb413677d4fe34a, terceiro pai). Os hashes dos arquivos, com a normalização Git do Windows, correspondem aos do stash. Os dois backups intermediários continuam no stash. Preservados os nove stashes e as alterações locais do House Mix.

Validação local: node --check dos scripts restaurados, TypeScript do projeto, abertura do Electron 45.0.0, alternância WebView → APK / SDK → WebView, resposta do IPC de configuração do LAB e renderização de /positivafm/player/tv na WebView. Rota e asset /assets/index-DyQjLGZ8.js responderam HTTP 200 no dist servido em 8080. Nenhuma regressão observada nesses fluxos. Instalação de APK, operação do emulador e teste na Fire TV física pendentes. Sem mudança no banco, commit ou push.

## 08/12/2026 — House Mix Offline First, primeira etapa emergencial

Base local `bafed598f`, branch `consolidacao/housemix-lotes-01-10`. Preservadas as alterações preexistentes nos XMLs de runtime e neste histórico, os arquivos não rastreados e os nove stashes.

Auditoria em leitura no Supabase Produção. Na amostra móvel de 24 h, os GETs bem-sucedidos de `xml-files/vmix-live` somaram 9,54 GB HIT e 2,03 GB MISS pelo cabeçalho de resposta. Confirmados quatro jobs ativos e `serve-xml-vmix-live` versão 11 com a implementação anterior. A origem integral dos 2.110 GB da fatura segue pendente. Dados, limites da amostra, inventário e roteiro de piloto estão em `docs/HOUSEMIX_OFFLINE_COST_CONTROL_20261123.md`.

Alterados `desktop/main.cjs` para deduplicar downloads simultâneos de imagens, `src/components/DesktopLocalMediaSync.tsx` para interromper retentativas imediatas de XML após 402/429 e `supabase/functions/_shared/vmixPng.ts` para compartilhar conversões simultâneas e impedir sobrescrita. Acrescentados teste Edge em `vmixPng_test.ts`, cenário 402/429 no teste existente do HMD e regras de eficiência em `AGENTS.md`. Nenhuma migration, escrita em produção, publicação, commit ou push.

Validação: TypeScript, 240 testes Vitest, 32 testes Node do Desktop, teste Deno isolado e check dos sete consumidores Edge passaram. O teste Deno confirmou uma listagem, conversão e upload para dez requisições concorrentes. Build Vite em `dist` concluído com avisos de classes Tailwind ambíguas e chunks grandes. A rota `/positivafm/player/tv` e o JS `/assets/index-B-FIVXkj.js` responderam 200 em 8080. SHA-256 do JS servido igual ao arquivo do build. Nenhuma regressão detectada nos testes executados.

Pendentes: piloto HMD/vMix e consumidor externo, aparelhos físicos e matriz de rede/reconexão, medição pós-piloto por cliente, atribuição da fatura, auditoria operacional dos demais módulos e reestruturação LAN/offline com fila persistente. Abertura de PR depende da validação e da autorização solicitadas no pedido.

## 08/12/2026 — House Mix Offline First, XML, egress e laboratório offline

Base `bafed598f` na branch `consolidacao/housemix-lotes-01-10`, com o primeiro lote já presente na árvore local. Mantidos os dados de runtime, stashes e arquivos anteriores. As consultas de produção foram somente leitura. Em 03/12 os GETs públicos observados em MISS registraram 2,94 GB em `xml-files/vmix-live` e 0,41 GB em `xml-files/broadcast`. A auditoria documenta os recortes de 02/12 e 03/12, os limites dos cabeçalhos e o inventário dos produtores XML. Ainda não há atribuição integral dos 2.110 GB faturados.

Alterados `DesktopLocalMediaSync.tsx` e `desktopXmlRefresh.ts` para compartilhar leituras simultâneas, respeitar atualização temporal de A Seguir e limitar eventos exclusivos de música aos quatro feeds dependentes. `SceneLayerCanvas.tsx` usa `sceneLiveFeed.ts` para compartilhar o ciclo por emissora. `serve-xml-tempo/index.ts` ganhou cache curto isolado por emissora. `authFetch.ts`, `requestBudget.ts` e `consumption.ts` agregam tráfego HTTP e reutilização local sem consultas extras. Os testes de clima e reutilização foram adicionados aos workflows locais correspondentes.

A API em `infra/offline-first/api/server.mjs` mantém checkpoint ao drenar o journal, ordena appends por emissora e oferece espera autenticada por novos eventos. `DeviceOutbox.cs` persiste a fila do dispositivo com DPAPI e reusa a chave depois de resposta perdida. Passaram o teste HTTP da API em loopback com PostgreSQL 17 descartável, duas identidades da mesma emissora e outra emissora para isolamento, 18 testes .NET, 43 testes Node e 2 testes Deno. As três migrations locais existentes foram usadas apenas no laboratório. O cluster descartável foi desligado ao final.

Pendências: ligar a fila e o journal a operações do Electron com regras de conflito por domínio, validar backups e provisionar LAN com TLS e firewall, medir WebSocket e assets fora do SDK, cobrir módulos e URLs restantes com clientes reais e homologar HMD, Locutor, vMix e players em rede e aparelhos físicos. Nenhuma escrita em produção, migration nova, deploy, commit, push ou PR.

Fechamento de validação local: TypeScript, 243 Vitest em 66 arquivos, checagem Deno de oito funções, `git diff --check` e build em `dist` aprovados. Build com avisos de Tailwind e tamanho de chunks. O preview restaurado em 8080 respondeu 200 na rota OTT `/positivafm/player/tv` e no asset `/assets/index-BEKbBljh.js`, cujo SHA-256 HTTP coincide com o arquivo local (`36D736064A81B4926A82BF56AD45061E52BBE096B2C2779F2BB7EDE15469EB14`). Sem testes físicos neste lote.

## 08/12/2026 — Integração Electron, clima local e consumo Realtime

Base local `bafed598f`, branch `consolidacao/housemix-lotes-01-10`, com os lotes offline anteriores na árvore de trabalho. Preservados XMLs de runtime, stashes e demais alterações. Adicionados `desktop/weather-replica.cjs` e teste. O processo principal e o preload integram a fila protegida de `tempo.xml` ao journal existente. A API restringe publicação ao dispositivo principal ativo e leitura à mesma emissora. HMD reutiliza o snapshot quando recente, mantém o arquivo que o vMix consome e preserva a fonte remota. Previsão do Desktop e Locutor têm acesso ao snapshot para os campos compatíveis. O host local volta a tentar iniciar sem bloquear abertura do Electron. O gate de exposição da API e as rotas de cenários com previsão completa permanecem como estavam.

Alterados os clientes Supabase e `consumption.ts` para contar frames e reconexões Realtime, e `desktop/main.cjs` para medir imagens nativas e reaproveitamento de clima. `WebLiveChat.tsx` consolida consultas concorrentes sem remover o evento Realtime ou o reparo de 5 s. O inventário e a revisão de egress registram o recorte de 01/12, com 2,05 GB declarados em MISS de vMix Live e 0,27 GB em broadcast.

Simulados: 245 testes Vitest e 34 Node passaram. O ensaio no runtime Electron usou `safeStorage` de verdade e transporte simulado para verificar criptografia e reenvio com a mesma chave após reconstruir a fila. O Electron atual avisou sobre a futura descontinuação da interface síncrona de `safeStorage`.

Integrados: API + PostgreSQL 17 descartável em loopback com dados sintéticos, publicação, leitura por dispositivo secundário, isolamento e conflito de idempotência. TypeScript e build em `dist` aprovados. A rota OTT e `/assets/index-Sdp5F1XU.js` responderam 200 no preview em 8080. SHA-256 do asset entregue igual ao arquivo local (`41E7421AF130A1E2A5D264D45017DA06B32E6FB7B0A88A3E3A52B2AFD932F659`). `git diff --check` passou.

Físicos pendentes: instalador do HMD com host/API, dois computadores na LAN, TLS/firewall do piloto, failover do principal e continuidade operacional do vMix, Locutor, cenários e Player. A fila integrada abrange clima. Outros domínios, auditoria de latência em aparelhos reais e atribuição histórica da fatura seguem abertos. Supabase somente em leitura, sem migration nova, publicação, commit, push ou merge.

## Checklist permanente — House Mix Offline First

Atualizar cada item com a evidência do lote e manter aberta toda pendência operacional. O número corresponde à seção do comando original.

| Seção | Estado e critério de fechamento |
| --- | --- |
| 1. Objetivo principal | Em andamento. Medir consumo em janelas comparáveis e homologar as funções da emissora antes de declarar redução global. |
| 2. Diagnóstico de produção | Parcial. Há recortes de gateway e Storage. Faltam os totais por serviço e a atribuição histórica dos 2.110 GB. |
| 3. Regras de trabalho | Verificadas por lote. Preservar alterações locais e dados reais, consultar produção em leitura e manter publicação sob autorização. |
| 4. Auditoria completa | Inventário inicial registrado. Completar frequência, bytes, origens, dependências e duplicações operacionais de todos os módulos, incluindo HMO, HMD, Locutor, Player, Preview, cenários, automação, interatividade, audiência, redes sociais, auth, Storage, Edge, RPCs, triggers e cron. |
| 5. HMD offline first | XMLs e arquivos locais persistem, assim como a fila protegida. Faltam CRUD e reconciliação por domínio, revogação offline e validação de reinício completo. |
| 6. LAN na emissora | Cliente privado HTTPS, autenticação, journal e API em loopback. Validar duas máquinas, TLS e firewall, descoberta/provisionamento, recuperação e autoridade única antes de ativar LAN. |
| 7. Realtime | Contratos atuais mantidos. Medir latência ao vivo, fan-out, reconexões e eventos perdidos em operação. |
| 8. Player Web, TV e mobile | Chat Web consolida leituras e registra reparos. Faltam teste físico, latência e auditoria de Smart Sync, Smart Break, Smart Buffer, Smart Background, ADS, login, pareamento e continuidade. |
| 9. XMLs | Inventário Edge e distribuição seletiva no HMD. Validar consumidores externos, XPath, viradas de programação e distinguir feeds de reparo de feeds temporais e operacionais. |
| 10. Storage e egress | Cache PNG, deduplicação nativa e recortes por prefixo. Investigar mídia, instaladores, segmentos, respostas sem tamanho e distribuição fora do SDK. |
| 11. Cenários | Um ciclo por emissora no estúdio e réplica do XML de estúdio no HMD. Validar cenários web horizontais, verticais e interativos e dados de previsão completos. |
| 12. Música no Ar | Eventos exclusivos restringem os XMLs dependentes. Medir latência e confirmar operação sem HMO aberto, reaproveitamento de arte e distribuição local. |
| 13. Edge e cron | Clima e PNG têm reutilização. Quatro jobs foram confirmados em produção por leitura. Faltam dependências, volume e consumo por execução dos demais workers. |
| 14. Consultas e autenticação | Cache de leituras selecionadas preserva escopo de autorização. Auditar duplicatas adicionais, revogação, licenciamento, isolamento e consultas fora do SDK. |
| 15. Falhas | Há backoff, deduplicação, recuperação da fila e último XML local. Faltam matriz física, troca de principal e reconciliação de conflitos de negócio. |
| 16. Consumo permanente | Métricas locais de HTTP, frames, reconexões, cache, fila e imagens nativas. Agregar histórico operacional e identificar bytes não observados. |
| 17. Metas financeiras | Abertas. Comparar egress cacheado e sem cache, invocações, mensagens e fatura após piloto. |
| 18. Implantação progressiva | Lotes locais com critérios de reversão. Validar piloto controlado antes de publicação ampla. |
| 19. Testes obrigatórios | Suítes simuladas e teste de API/PostgreSQL isolado registrados separadamente. Matriz física, falta de internet, LAN e latência continuam abertas. |
| 20. Entrega final | Continuidade e auditoria atualizadas. Fechamento depende da homologação, medições antes/depois e autorização para PR e publicação. |

### Checkpoint — 08/12/2026, sete feeds e prontidão LAN

- Base `bafed598f`, branch `consolidacao/housemix-lotes-01-10`, com os lotes anteriores e os XMLs de runtime preservados. A fila nativa e o journal de clima agora também atendem roteiro, enquete, batalha, quiz, cenários de estúdio e TClock. O HMD aplica os arquivos pelo caminho de vMix existente. Réplicas novas são elegíveis apenas em reparos, por até 10 s, com espera local limitada a 600 ms e fallback para a fonte remota. Mudanças Realtime, reconexão, A Seguir, Música no Ar e demais fluxos temporais seguem pelas regras anteriores.
- O código inclui um listener TLS candidato exclusivo para snapshots. Exige interface privada atribuída, CIDRs admissíveis, credencial de dispositivo e limites. O piloto permanece desabilitado. Para retomada, validar primeiro o gate em duas máquinas, incluindo certificar nome/IP, restringir firewall, testar revogação, desconectar/reconectar, medir o rendimento do snapshot e comprovar restauração do backup. A promoção de reserva e os domínios com escritas de negócio continuam pendentes.
- O download nativo reutiliza PNGs entre categorias por URL e emissora, mantém a classificação do destino e mede bytes Supabase separadamente. O chat mantém reparo de 5 s e registra mudanças observadas só no reparo sem guardar mensagens. Em nova amostra de egress, 405 GETs MISS de vMix Live com produto de agente `node` somaram 2,113 GB de corpo declarado. Atribuição a aplicativo/versionamento e à fatura depende de telemetria comparável e dados da organização.
- Testes simulados: 245 Vitest na suíte em lote, 10 Vitest direcionados após os casos adicionais e 46 Node de Desktop, rede e TLS. A integração API/PostgreSQL 17 descartável confirmou autorização, isolamento, chave idempotente, leitura por um secundário e espera despertada pelo commit do roteiro. O banco descartável foi desligado. TypeScript, build em `dist` e `git diff --check` passaram. A rota OTT e `/assets/index-C4yfEu5T.js` retornaram HTTP 200 em 8080, com SHA-256 igual ao arquivo local.
- Pendências imediatas: testes físicos e de rede, reutilização real de snapshots por emissora, audiência e cenários externos, integração de operações de negócio por domínio, revisão do intervalo do chat com dados de campo e atribuição do egress histórico. Nenhum write em produção, migration nova, publicação, commit, push ou merge.

### Checkpoint — 08/12/2026, atribuição dos PNGs de vMix Live

- Base local `bafed598f`, branch `consolidacao/housemix-lotes-01-10`, com os lotes anteriores e os XMLs de runtime preservados. No recorte de 24 h, 49 GETs na faixa de 5,22 MB somaram 255.793.719 bytes declarados. Todos tiveram chamada a `serve-xml-vmix-live` da mesma emissora e endereço em até 5 s antes. Foram 43 HIT e seis MISS. O agente `node` e a leitura nativa do XML apontam para o fluxo HMD/Electron. A identidade do binário por trás de NAT e a tag de origem de cada objeto continuam sem confirmação histórica.
- `serve-xml-vmix-live/index.ts` e `_shared/vmixDesktopArtwork.ts` oferecem origem JPEG/WebP pública, dimensionada e validada para o HMD que solicita `hmd_assets=1`. `DesktopLocalMediaSync.tsx` e `desktopLocalXml.ts` preservam o PNG final e a URL publicada como fallback, sem levar a anotação para o XML local. O processo nativo em `desktop/main.cjs` identifica seus próprios GETs de `vmix-live` e conta seus bytes. O lookup público de artista foi deduplicado por isolado.
- Regressão completa com 249 testes Vitest em 68 arquivos, TypeScript, 3 testes Deno, checagem Deno da função e build local aprovados. `/positivafm/player/tv` e `/assets/index-Df_wvjoG.js` responderam 200 no preview 8080. SHA-256 do JS servido igual ao arquivo local (`A1FAC508F5C6D43D676668F21F8633443D7E0A5199F66299C11D1FF63D9FBDD0`).
- As 20 seções seguem acompanhadas acima. Permanecem abertos os totais de egress por serviço para reconciliar a fatura, comparação antes/depois após piloto, confirmação em dois computadores e vMix físico, e operações de negócio com regras de conflito e autorização por domínio. Supabase acessado somente para leitura de logs e consultas, sem migration nova, publicação, commit, push ou merge.

## 09/12/2026 — Migração local, restauração do backup e prontidão do servidor

**Base e preservação.** Branch de trabalho `consolidacao/housemix-lotes-01-10`, base `bafed598f`, nove stashes preservados. A PR #381 está aberta em rascunho, sem merge. O head `42b19817f006a05a40e0b50f6a3cb2d94ce240a1` foi baixado sem alterar a árvore de trabalho. Build, Edge, schema, Desktop e suíte completa têm execuções com sucesso nesse head. O contrato de aceite tem execuções histórica de falha e de sucesso. A referência anterior `3a799f666` tem os 52 arquivos do lote offline, com a diferença local em `Promocoes.tsx` preservada. A branch local de revisão `review/housemix-local-migration-20261209` usa o head integrado da PR como base. Backups, cópia restaurada, inventários, credenciais e XMLs de runtime ficam fora do Git.

| Etapa nova | Estado verificado e retomada |
| --- | --- |
| 1. Resgate e inventário | Backup de 09/12 conferido pelo SHA-256 antes/depois. Restauração transacional executada no PostgreSQL 17 separado, somente loopback, banco `nexohub_restaurado_20261209`. Instância desligada após validação. Inventário Storage gerado localmente e plano de egress zero executado. |
| 2. House Mix Server | A API autenticada de snapshots, TLS restrito e login local foram testados com dados sintéticos. Falta ligar licenciamento local, autoridade de dados operacionais e provisionamento automático do instalador ao produto. |
| 3. HMD real | Sete feeds e a fila nativa permanecem no fluxo de produção existente. Falta conectar os módulos de gravação a contratos locais por domínio, com mapeamento de emissora, autorização e conflitos antes de usar dados reais. |
| 4. LAN | TLS de snapshots validado em loopback, incluindo certificado, limitação, rotas permitidas e endereço real do socket. Seleção de principal e sucessão por revogação testadas no mesmo banco. Falta validar em duas máquinas e habilitar o piloto conforme o gate. |
| 5. Externo | Preservados HMO e Nexo Player no caminho atual. A prova de conexão de saída e a avaliação de Hostinger dependem da topologia e das credenciais autorizadas. |
| 6. Redundância | Ensaio `pg_dump`/`pg_restore` no PostgreSQL descartável com digests iguais em cinco tabelas. Arquivos e replicação física, rotação, backup automático e contingência controlada ainda precisam de implantação e piloto próprios. |
| 7. Teste definitivo | Suítes de API e operação local com PostgreSQL sintético passaram. Falta instalar HMD, bloquear Supabase em ambiente controlado e testar hardware, reinício e continuidade em rede real. |

**Cópia local protegida.** O cluster encontra-se em `%LOCALAPPDATA%\NexoHub\Restore-2026-12-09\pgdata`; a credencial administrativa isolada está protegida com DPAPI no perfil. Na restauração, 158 relações de tabela, incluindo partições, 176 funções de usuário, 95 FKs validadas, zero índices inválidos, 52 triggers de aplicação e 154 políticas. Registros contados sem duplicar partições: 35.806 em `public`, 9.090 em `auth`, 7.362 em `realtime` e 43.370 em `storage`. O banco restaurado é de inspeção, sem aplicação apontada para ele.

**Compatibilidade.** Roles de compatibilidade sem login, proprietários e grants da nuvem não reaplicados. Excluídos do TOC local `pg_cron`, `pg_net`, `supabase_vault`, seus registros/sequências dependentes e event triggers administrados. O arquivo `excluded-toc.txt`, guardado fora do Git, identifica as entradas. O dump original guarda o material excluído. A primeira tentativa transacional reverteu ao encontrar uma sequência do cron; a segunda verificou o destino vazio antes de restaurar. Auditoria estática da cópia encontrou 41 funções com referência a Auth, 13 a Storage, 15 a Realtime e 3 a extensões de serviços. Preservar autenticação, bucket/tenant, contratos RPC, broadcasts, cron, segredos e Edge Functions na substituição por serviços locais.

**Storage.** Há 43.282 entradas de objetos e 57.757.350.610 bytes declarados no inventário. `plan-storage-export.mjs` gera destinos imutáveis e aplica orçamento de bytes, reutilizando versões confirmadas por recibos verificados. O ensaio com orçamento zero agendou zero transferências. Próximo passo de Storage é decidir a ordem operacional dos buckets e validar os recibos por SHA-256 antes de qualquer execução com orçamento autorizado.

**Recuperação do servidor.** Principal dos snapshots determinado pelo cadastro ativo no mesmo banco. Um segundo principal não escreve enquanto o anterior continua ativo. Após revogação explícita, só os snapshots publicados pelo novo principal ficam elegíveis. A fila criptografada retém payloads rejeitados definitivamente, libera os seguintes e mantém erros transitórios pendentes. Abrange snapshots e não muda as permissões de dados de negócio.

**Validação executada.** API de snapshots e API de login local passaram contra PostgreSQL descartável, incluindo isolamento, revogação, proposta concorrente de principal e retomada após revogação. O listener TLS passou em três testes de certificado, rota, endereço real e limite. O ensaio de restauração sintética conferiu digests de quatro emissoras, sete dispositivos, oito registros de fila, oito eventos de auditoria e uma conta de operador. O planner e a fila de rejeição passaram nos testes locais. Nenhum desses ensaios representa habilitação da LAN física ou HMD 100% offline.

**Retomada exata.** Usar o PostgreSQL 17 instalado e a cópia isolada para validar o mapeamento da emissora e o contrato do primeiro domínio de leitura, Programas. Construir a API com credencial dedicada e regras de acesso por estação antes de trocar o consumidor no HMD. Conservar o cliente Realtime e os formatos XML atuais durante o piloto. A aprovação do checklist físico e do orçamento de Storage permanece necessária para as respectivas operações externas. Nenhum push, merge, deploy, download de Storage ou alteração na origem.

### Checkpoint — 09/12/2026, contrato persistente de Programas

Base de revisão `d391d0a7a2cf115594b1915bd5e559b7f329d106`, PR #382 sobre o trabalho da #381. A branch de trabalho continua `consolidacao/housemix-lotes-01-10`. Preservados os arquivos locais preexistentes e nove stashes. Sem commit, push, merge ou deploy.

A migration local aditiva `004_local_programs.sql` e `api/program-routes.mjs` introduzem persistência de um subconjunto explícito de Programas. Exigem dispositivo e sessão local vinculados à mesma emissora. A escrita é restrita a owner/admin, com versão esperada, chave idempotente e inativação lógica por `ativo`. A transação serializa as gravações por emissora e registra o evento no journal junto com o dado. A API entrega snapshot com cursor consistente, páginas de até 50 eventos, espera de até 25 segundos e confirmação monotônica por dispositivo. O limite inicial é 500 programas por emissora. A flag `HOUSEMIX_ENABLE_LOCAL_PROGRAMS=true` é necessária. O provisionador e os consumidores atuais continuam no caminho anterior. Campos de arte, apresentadores, grade variável e demais campos ainda exigem mapeamento antes de migrar qualquer registro.

**Validação integrada local.** PostgreSQL 17 descartável em 127.0.0.2:8080, quatro migrations, Node 24 e API isolada em 127.0.0.3:8080 via preload temporário para manter o preview em 127.0.0.1:8080. Passaram autenticação local, revogação, sessão vinculada a dispositivo, recusa de escrita por operador, entrega após commit, reenvio idempotente, disputa de versão, replay, cursor inválido, snapshot e confirmação monotônica. O cluster sintético foi desligado. A primeira tentativa direta colidiu com o preview, que devolveu HTML no health; a execução final usou loopback separado. 13 testes unitários de senha, TLS, configuração de rede e planejamento Storage passaram com `--test-isolation=none`. O workflow de schema ganhou a aplicação da migration 004. Não houve testes físicos.

| Seção da ordem de 22 itens | Estado e pendência |
| --- | --- |
| 1–2. Missão e continuidade | Base de revisão identificada. Migração operacional em aberto. |
| 3. Planos A/B/C | Plano A parcial. Provisionamento operacional, B e C pendentes. |
| 4. Realtime | Journal, replay, snapshot e ACK de Programas no backend. WebSocket autenticado, fila de cliente persistente, detecção de lacunas, reconexão e testes de reinício pendentes. |
| 5. Desempenho | Paginação e espera limitadas. Medições sob carga e vMix pendentes. |
| 6–7. Gateway e HMO | Integração e homologação remota pendentes. |
| 8–10. HMD, Locutor e Players | Consumidores existentes preservados. Integração de login, Programas e demais domínios pendente. LAN de snapshots tem ensaio local anterior. |
| 11–12. Super Admin e autoridade | Painel, promoção, prevenção de duas autoridades e retorno ao A pendentes. |
| 13–14. Backup, réplica e Storage | Restauração isolada, inventário e orçamento zero concluídos anteriormente. Automatização, replicação e verificação de arquivos pendentes. |
| 15–16. Dependências e instalador | Inventário inicial no checkpoint anterior. Mapeamento por domínio e provisionamento integrado pendentes. |
| 17. Observabilidade | Instrumentação anterior preservada. Métricas de atraso local, custo e reconciliação de egress pendentes. |
| 18. Homologação | Testes sintéticos e integrados locais registrados. Ensaio físico e cenários de falha ainda pendentes. |
| 19. Sequência | Etapa 1 parcial. Etapas 2–8 aguardam os contratos e gates correspondentes. |
| 20–21. Continuidade e regras | Trabalho local, flag desligada por padrão e sem alterações de produção. |
| 22. Início imediato | API e journal do primeiro domínio implementados. |

**Próxima ação.** Mapear em leitura a propriedade real de `public.programas`, seus vínculos, exceções de grade e campos de mídia. Validar o importador por estação com dados sintéticos e paridade de IDs antes de ligar o login local e o consumidor real do HMD ao novo contrato. Manter a distribuição em produção até a homologação da paridade, da LAN e da recuperação.

A inspeção estática de `src/integrations/supabase/types.ts` identificou 20 campos em Programas, incluindo `user_id`, `deleted_at`, vínculos com apresentadores, grade variável e quatro campos de arte. As migrations registram pelo menos seis referências externas ao ID de Programas. O contrato local inicial preserva UUIDs e rejeita campos desconhecidos. A migração completa precisa validar a correspondência entre `user_id` e a emissora, conservar `deleted_at` e manter essas referências e os arquivos de mídia.

### Checkpoint — 09/12/2026, WebSocket de Programas e bundle do HMD

- `api/program-realtime.mjs` liga o WebSocket ao journal da etapa anterior. O upgrade nativo exige credencial de dispositivo e sessão local nos cabeçalhos, recusa origem de navegador e mantém a exposição no listener principal de loopback. O listener LAN de snapshots segue separado. O protocolo começa em `/v1/programs/realtime?after=<cursor>`, envia páginas contíguas de até 50 eventos e espera `{"type":"ack","cursor":"..."}` após a aplicação. `confirmed` só sai após persistir o checkpoint por dispositivo. Heartbeat, revalidação de identidade, limite de conexões e prazo de ACK limitam consumidores lentos. A leitura periódica do journal cobre notificações perdidas. A flag padrão permanece desligada.
- A suíte integrada reproduziu entrega, desconexão sem confirmação, replay, aplicação em memória, confirmação e dois dispositivos recebendo a mesma gravação e persistindo checkpoints independentes. Também rejeitou a sessão de outra emissora. PostgreSQL 17 descartável e API em loopbacks separados na porta 8080. Falta homologar persistência no consumidor real, reinício do Windows e rede física.
- O bundle ESM do HMD falhava ao carregar dependências CommonJS que usam `require` dinâmico. O comando de build passou a declarar `createRequire`. O arquivo empacotado conserva o caminho esperado pelo host nativo.
- `api/scripts/audit-program-ownership.sql` prepara auditoria agregada e somente leitura de `programas.user_id` em relação a `empresa_config.user_id`, grades, apresentadores, mídia, exclusão lógica e FKs. A tentativa com o papel `postgres` falhou porque esse papel não tem senha na cópia isolada. A instância foi desligada. Recuperar o nome do papel administrativo provisionado antes de repetir. A correspondência por proprietário é um candidato e exige vínculo explícito com o tenant local antes de importar.
- Checklist de 22 seções acima continua vigente. Avanços nas seções 4, 5, 8, 16, 18 e 22 limitados ao transporte, testes sintéticos e carregamento do bundle. A próxima implementação é confirmar o mapa de tenants, importar o contrato completo com paridade de IDs e acoplar o consumidor HMD autenticado para aplicar eventos antes de confirmar o cursor. Os demais domínios, A/B/C, Gateway e Super Admin continuam pendentes. Nenhuma alteração de dados reais, commit, push, merge ou deploy.

### Checkpoint — 09/12/2026, auditoria da restauração

- A cópia isolada foi auditada com o papel provisionado `restore_admin`, credencial DPAPI, loopback e transação somente leitura. A instância foi desligada após as consultas. Nenhuma alteração de autenticação ou de dados.
- Os 91 programas pertencem a quatro proprietários, cada um associado de forma unívoca a `empresa_config`. Há oito chaves estrangeiras de entrada, todas validadas. Contagens de paridade: 83 programas com mídia, 78 com apresentadores, dois com grade variável e quatro excluídos logicamente. As 83 referências distintas por programa a apresentadores incluem uma referência ausente e nenhuma referência a outro proprietário. A referência ausente deve permanecer registrada com o UUID original até decisão explícita de reparo. Nenhum horário inválido, estúdio vazio ou conjunto vazio de dias chegou à auditoria. Ainda falta comparar o conteúdo dos arquivos de mídia e cadastrar os vínculos explícitos com tenant local.
- Seções 2, 8, 14, 15 e 18 avançaram na auditoria da migração. O ensaio integrado do checkpoint anterior também passou com o bundle empacotado que o HMD carrega. Integração no formulário real, persistência no consumidor, Supabase bloqueado, LAN física e migração dos demais módulos continuam em aberto.

### Checkpoint — 09/12/2026, persistência no consumidor do journal

- `desktop/local-journal-replica.cjs` persiste registros e cursor no mesmo arquivo, com gravação temporária e troca atômica. A interface recebe o mecanismo de criptografia da aplicação e a função que aplica cada evento do domínio. Rejeita lacunas e snapshots mais antigos, reaplica páginas sem duplicar registros e só retorna o cursor para ACK após a gravação.
- O teste integrado da API e do WebSocket em PostgreSQL descartável aplicou eventos em arquivo temporário, recriou o consumidor, reaplicou a página entregue antes da desconexão e verificou rejeição de lacuna e confirmação após persistência. O teste usou dados sintéticos e adaptador de criptografia simulado. Falta ligar a réplica a `safeStorage`, ao login local e ao formulário real do HMD.
- Seções 4, 8 e 18 avançaram no contrato reutilizável de aplicação. As demais pendências do checklist seguem abertas. O checkpoint anterior está na branch local da PR #382 em `14f7baec3`. A branch de trabalho e as alterações alheias permanecem preservadas.

### Checkpoint — 09/12/2026, integração piloto do formulário Programas no HMD

- Os commits `14f7baec3` e `1a22417ee` foram verificados e publicados na branch da PR #382. O formulário existente seleciona o piloto via IPC, com login local, leitura, gravação com versão, inativação e exclusão lógica. No modo local não chama a API de Programas do Supabase nem faz upload de artes na nuvem. A ponte exige renderer principal confiável e mantém credencial de dispositivo e token no processo principal.
- O transporte nativo recebe eventos do WebSocket, grava réplica e cursor com `safeStorage` e confirma ao servidor após persistir. Inclui recuperação incremental e backoff com jitter. Ativação requer `HOUSEMIX_ENABLE_LOCAL_PROGRAMS=true`, `HOUSEMIX_PROGRAMS_API_URL` em loopback, `HOUSEMIX_PROGRAMS_OWNER_ID` e credencial de dispositivo dedicada em `HOUSEMIX_PROGRAMS_DEVICE_KEY`. A flag está desligada por padrão. O piloto deve ser exercitado somente com banco sintético até liberar importação de uma emissora.
- O contrato local aceita IDs de apresentadores, grade variável, classificação, tipo, referências de selo, capa e thumb e marca de exclusão lógica. O teste integrado nativo comprovou viagem de ida e volta desses campos e preservou um UUID sintético sem apresentador correspondente. O fluxo de importação dos registros restaurados, a verificação de arquivos de mídia e a integração de Apresentadores como cadastro local ainda precisam ocorrer.
- Seções 4, 8 e 18 avançaram no código do consumidor real. O PostgreSQL sintético e a ponte nativa foram testados em loopback. A validação do formulário em JSDOM bloqueia consultas ao Supabase mediante mock. Falta validar no Electron instalado com bloqueio completo de rede, incluindo login inicial do aplicativo, duas máquinas, reinício e manutenção de mídias. O piloto é exclusivo de Programas. Demais domínios, planos A/B/C, Gateway, Backup Server e Super Admin continuam no checklist.

### Checkpoint — 09/12/2026, provisionamento do Plano A

- O provisionador de novos bancos carrega as migrations 003 e 004 em sequência após 001 e 002. A verificação de empacotamento exige os quatro arquivos e inclui o teste do formulário local. Esse caminho abre a instalação sintética do cliente sem aplicar migrations na origem nem atualizar bancos existentes.
- O build .NET 8 do provisionador passou sem avisos, após restaurar dependências NuGet. O TypeScript e o teste do formulário existente passaram. O teste cobre login local, leitura, atualização via eventos da ponte e gravação de edição com versão, com Supabase bloqueado por mock. A suíte nativa/API/PostgreSQL passou em loopback, preservando UUID de apresentador sintético ausente, mídias, grade variável e exclusão lógica no payload persistido.
- Seções 3, 8, 16 e 18 avançaram. A integração está publicada na PR #382 em `6379b35f3`. Próxima ação verificar o instalador em ambiente descartável com dispositivo e operador locais, usar bloqueio real de rede e validar a origem de mídia e o mapa de importação antes de qualquer piloto com dados reais. Gateway, Backup, B/C e Super Admin continuam pendentes.

### Checkpoint — 09/12/2026, importação por emissora e distribuição de Música no Ar

- O HMD instalado em Program Files está na versão 1.0.94. O índice do `app.asar` não contém a ponte local de Programas. A homologação exige um instalador construído com o checkpoint atual e um perfil descartável com bloqueio de rede. A instalação existente permaneceu intacta.
- `import-station-programs.mjs` oferece prévia padrão, sem destino de gravação. Usa a origem restaurada em transação somente leitura e exige vínculo explícito entre empresa e proprietário. A aplicação usa PostgreSQL local em loopback, valida associação do proprietário e dispositivo principal ativo no destino e insere apenas em estação sem Programas. Dados, cópias de origem, cadastro de apresentadores, recibo e journal são atômicos. Reenvio idêntico retorna o recibo. Alteração na fonte, destino já populado ou incompatibilidade interrompe a importação. A API de Programas e o importador compartilham o append do journal. O formulário lê os apresentadores importados no snapshot inicial.
- Prévia real somente leitura, sem saída de registros ou mídia, confirmou quatro emissoras, 91 programas, 110 apresentadores e uma referência ausente preservável. **66 programas excedem o limite do contrato por imagens em data URL**. A inspeção sem esses campos encontrou zero outras incompatibilidades. O inventário em memória de mídia calcula volume deduplicado e referências inválidas sem exportar bytes. Aplicação real continua bloqueada até a materialização autenticada das imagens com verificação de integridade.
- Música no Ar e Curiosidades agora são elegíveis à distribuição de `musica.xml` pelo mesmo journal de snapshots que atende Roteiro e vMix. O reparo do HMD e do Locutor aceita até 3 segundos de idade; os disparos Realtime e o fallback existente seguem o caminho anterior. O contrato recusa payload do Broadcast completo sob o nome reduzido. O piloto LAN existente continua sujeito às respectivas flags e homologação.
- Validação local: PostgreSQL descartável aprovou prévia, isolamento, importação atômica, replay idempotente, IDs, mídia referenciada, grade variável e exclusão lógica. API e ponte nativa passaram no mesmo banco sintético. Quatro testes de réplica de XML passaram. Seções 3, 4, 8, 9, 14, 15, 16 e 18 avançaram. Próximas ações são materializar os bytes de mídia com SHA-256, homologar pacote isolado, e prosseguir com os contratos operacionais de Roteiros, vMix e Automações. Nexo Backup, B/C, Gateway e Super Admin permanecem abertos.

### Checkpoint — 09/12/2026, mídia autenticada e homologação isolada

- As quatro emissoras passaram na nova prévia da restauração em modo somente leitura. As 66 referências embutidas resultaram em 46 objetos distintos e 2.475.251 bytes. Todos os objetos foram extraídos para o perfil local fora do Git com AES-256-GCM e chave protegida por DPAPI. Uma segunda leitura autenticou os 46 arquivos, conferiu SHA-256 e criou zero cópias adicionais. A instância restaurada foi desligada. Nenhum registro foi importado no banco operacional.
- A migration 006 introduz armazenamento por emissora com SHA-256 verificado no PostgreSQL. O importador preserva a linha original e grava no journal apenas a referência curta. A rota de mídia exige dispositivo e operador da mesma emissora. O HMD valida novamente os bytes e carrega a imagem quando entra na área visível. Os 66 programas deixaram de ser incompatíveis na prévia. URLs externas que já existiam permanecem preservadas e exigem estratégia própria para acesso offline.
- A variante `-Homologation` do empacotador tem identidade de aplicativo, instalador e perfil separados. Abre o formulário real de Programas e bloqueia HTTP(S) e WebSocket no renderer. O processo principal só acessa a API de Programas em loopback. Essa variante pula atualização, registro de protocolo e inicialização do host que usa o armazenamento normal de credenciais. Usar exclusivamente a API sintética iniciada à parte. A instalação existente segue intacta.
- O fluxo de publicação de Roteiros FM envia a cópia portátil à fila LAN após salvar o XML de vMix. A fila nativa exige o papel principal. O salvamento local não aguarda rede e a reconciliação da nuvem segue no caminho anterior.
- PostgreSQL descartável verificou importação de mídia, preservação da referência original e bloqueio entre emissoras e sem sessão. Quatro testes do formulário e da publicação de Roteiros passaram, além de tipos, frontend e builds do host e provisionador. Seções 4, 8, 9, 14, 16 e 18 avançaram. A homologação instalada, a migração operacional de Música no Ar, Curiosidades, Roteiros, vMix, Automações e Locutor, e os planos de contingência, Backup, Gateway e Super Admin continuam em aberto.

### Checkpoint — 09/12/2026, verificação do instalador de homologação

- O primeiro instalador local foi gerado, mas a leitura de retorno encontrou divergência de SHA-256 no `app.asar`. O executável foi separado com extensão `.invalid` e não foi instalado. A primeira execução coincidiu com uma alteração de código durante o empacotamento.
- O empacotador de homologação passou a gerar o aplicativo desempacotado, verificar hashes do manifesto, processo principal, ponte de mídia e HTML e conferir identidade e ausência de arquivos privados identificáveis. O NSIS só roda após essa verificação, usando o pacote já validado. O caminho normal de release não mudou. O checkpoint `71130784e` da mídia e do Roteiro já está na PR #382.

### Resultado — 09/12/2026, instalador local verificado

- A segunda execução verificou o ASAR antes do NSIS e concluiu com sucesso. Artefato local não assinado em `release-homologacao/House-Mix-Desktop-Homologacao-1.0.3-Setup.exe`, 374.775.670 bytes, SHA-256 `12C9BE131D7C5177E912ACD55A671C786B495D6F327A2510077C16124363E56B`. Gerado a partir da árvore de trabalho local com endpoint Supabase fictício. A identidade é separada e o instalador foi mantido fora do Git. Execução instalada e teste físico continuam pendentes.

### Checkpoint — 09/12/2026, recuperação do backup incremental de Programas

- Recuperados três arquivos do ZIP de continuidade e conferidos por hash Git contra os bytes originais. A base remota `fd0ead017` foi preservada. O teste Node 22.16 executado em ambiente isolado passou (1 teste), verificando retomada incremental, criptografia, arquivo adulterado e emissora incorreta. Incluído na suíte CI de schema.
- O script recuperado exige dispositivo standby, sessão de operador, tenant explícito e API em loopback. Arquivos cifrados por AES-256-GCM vinculam tenant e intervalo ao AAD. Ainda não é réplica operacional, backup completo ou failover: não há transporte WAN, serviço automático, recuperação dos dados no PostgreSQL, provisionamento seguro da chave ou testes físicos. Não ativar em produção. O ZIP não contém todos os scripts locais de homologação; não declarar a homologação instalada aprovada.

### Checkpoint — 09/12/2026, verificação independente de recuperação de Programas

- A inspeção de arquivos cifrados reconstrói em memória as últimas versões de Programas, verifica continuidade por sequência e versão, exige checkpoint de origem independente e calcula digests determinísticos dos eventos e do estado. Não grava dados, não promove servidor e não produz arquivos em texto claro. Rejeita páginas malformadas e arquivos não regulares na inspeção.
- Node 22.16: quatro testes de backup/recuperação passaram em diretórios sintéticos (retomada, adulteração, isolamento, replay, lacunas, truncamento e versão). Código/teste conferidos por hash Git contra os arquivos executados; CI ampliado. A verificação cobre Programas, não os apresentadores, mídias, autenticação ou o banco inteiro. Próximo passo: integrar verificação com checkpoint independente e réplica transacional de domínio, provisionar credenciais e construir transporte remoto autenticado; promoção A/B/C continua bloqueada.

### Checkpoint — 09/12/2026, paridade do backup de Programas com a origem

- A API local oferece checkpoint consistente por emissora (cursor e digest de estado em transação de leitura repetível) exclusivo de standby autenticado e operador owner/admin. Standby não pode gravar Programas na origem. O script de backup verifica paridade com esse checkpoint, separa eventos concorrentes posteriores, limita o trabalho e não marca sincronização parcial como verificada. Rejeita rollback da origem, lacunas, tenant incorreto e divergência de conteúdo.
- Seis testes Node locais de backup, recuperação e captura de checkpoint passaram; os arquivos testados foram conferidos por hash. Acrescentado teste de integração no CI para API/PG, autorização de standby e backup criptografado, ainda sujeito ao resultado do workflow. O transporte permanece loopback; credenciais de serviço, retenção de recibos fora do arquivo, agendamento, replicação completa e promoção segura continuam pendentes. Não há autorização de produção nem tráfego adicional de nuvem.

### Checkpoint — 09/12/2026, backup integral criptografado do PostgreSQL local por emissora

- Adicionado backup lógico consistente via snapshot exportado do PostgreSQL, restrito a `housemix_local` em loopback, um único tenant e sem schemas legados de nuvem. O fluxo `pg_dump` escreve diretamente em AES-256-GCM com limite de bytes, vincula tenant/ID ao AAD, verifica autenticação e SHA-256 por releitura e publica por hard link sem substituir arquivos anteriores. Uma falha do produtor ou excedente não publica backup. Não executa restore em produção nem grava texto claro em disco.
- Dois testes unitários da criptografia/publicação passaram localmente; sintaxe dos cinco arquivos conferida e conteúdo publicado comparado por hash Git. Acrescentado teste CI com `pg_dump`/`pg_restore`, duas bases descartáveis, seis migrations, comparação de linhas e binários e rejeição de outro tenant. A integração ainda depende do resultado de CI. O backup cobre o banco local, não mídias externas ou configurações fora dele. Agendamento, provisionamento DPAPI/ACL, envio ao Nexo Backup, retenção, autorização de recuperação e homologação Windows continuam pendentes. Nenhuma execução sobre dados reais ou nuvem.

- A execução `48303331780` aprovou 11 testes e o backup incremental integrado, mas falhou na restauração: `pg_restore` do runner gerou `SET transaction_timeout` incompatível com o servidor 16. Não ignorar erros de restore. Corrigido o CI para executar utilitários da mesma major do PostgreSQL dentro do contêiner existente; backup local agora recusa `pg_dump` de major incompatível. Nova execução precisa confirmar a correção.

### Checkpoint — 09/12/2026, proteção do consumidor Realtime e do login nativo

- O CI `48303864646` passou após alinhar `pg_dump` e `pg_restore` à major do PostgreSQL; os quatro workflows do checkpoint `40edeef4` foram aprovados. O ensaio do backup integral restaurou seis tabelas sintéticas em base independente e comprovou paridade de registros e mídia binária, sem tocar em produção.
- O consumidor do journal agora serializa operações pelo caminho absoluto da réplica, inclusive quando dois watchers se sobrepõem na reconexão, e rejeita cursores além do BIGINT. O login IPC confere identidade de tenant e papel de dispositivo antes de transmitir senha, ignora tentativa de login substituída e oferece revogação de sessão. O piloto segue desativado. Não introduz fallback Supabase.
- Três testes Node locais passaram (concorrência entre instâncias, cursor obsoleto, isolamento, login antes da senha e dispositivo incorreto), com hashes conferidos. Foram incluídos no build CI; alterações de IPC e formulário aguardam os checks completos e teste do Electron instalado. Não confundir com homologação física.

### Checkpoint — 09/12/2026, concorrência ACK/heartbeat

- Os quatro workflows de `dbf9bfeb` passaram. Corrigida corrida no WebSocket: heartbeat de sessão enquanto página aguarda ACK não ocupa a trava de gravação, e ACK repetido durante persistência não encerra conexão. Adicionado teste com autenticação e persistência deliberadamente suspensas, usando WebSocket real; resultado CI deve ser verificado. Mantida revogação de sessão e limite de espera. Piloto segue desativado.

### Checkpoint — 09/12/2026, transporte candidato de Programas em LAN

- API principal continua em loopback. O listener HTTPS privado existente pode servir Programas somente quando o piloto de Programas e as duas aprovações LAN explícitas estiverem habilitados. Rotas de administração/enrollment/backup seguem bloqueadas; HTTP e WebSocket usam o endereço real do socket, orçamento por peer e autenticação já existente. Wake pós-commit notifica ambos os listeners.
- Cliente Electron nativo admite endereço IPv4 privado somente via HTTPS, com certificado de servidor previamente provisionado, verificação de nome/IP e pin da folha; sem redirect, sem aceitar TLS inválido. O arquivo de certificado deve ser distribuído por canal confiável. Teste em loopback TLS com credenciais sintéticas incluído em CI. Nenhuma LAN foi habilitada nas emissoras; teste físico, provisionamento e integração com os demais domínios seguem obrigatórios.

### Checkpoint — 09/12/2026, contrato local inicial Música no Ar

- Migration 007 adiciona estado local, histórico imutável por início real, journal com confirmação por dispositivo, catálogo de curiosidades e bloqueadas por emissora. API opt-in, principal ativo como escritor, transação atômica e replay idempotente; início antigo ou conflitante rejeitado. Curiosidade lida do catálogo local com TTL de 20 segundos. WebSocket de Música com cursor independente. Histórico retorna 50 últimas sem apagar registros.
- Testes unitário e PostgreSQL/WebSocket sintético incluídos no CI, aguardando execução. Flag desligada e Música em loopback. Importação de catálogo/histórico/bloqueadas, preservação de IDs legados, escrita administrativa, outbox durável no HMD, integração dos consumidores e Gateway ainda pendentes. A API não substitui a autoridade de produção.

### Checkpoint — 09/12/2026, cliente nativo e fila durável de Música

- Cliente local de Música reutiliza transporte autenticado de Programas em loopback, mantendo domínio, credencial e cursor separados. A réplica mantém estado + últimas 50 em arquivo único, persiste antes do ACK e mascara curiosidades expiradas ao projetar. A fila cifrada recebe operações antes de publicar e somente retira item após confirmação correspondente; preserva operações em falha, reinício ou conflito e não descarta ao atingir limite. A API devolve ID da operação para verificação de recibo.
- Dois testes nativos adicionados ao CI (criptografia real sintética, resposta perdida, reinício, replay e expiração). Ainda não há conexão desse cliente com o renderer de Música no Ar, agendamento da fila, cadastro/edição, importação de dados reais ou transporte LAN de Música. O piloto segue desativado e nenhuma mudança de produção foi executada.

### Checkpoint — 09/12/2026, captura local sem bloqueio de rede

- O CI de `490bb2c9` aprovou os quatro workflows, incluindo o ensaio PostgreSQL/WebSocket do domínio Música. A fila nativa foi ajustada para não manter a trava de disco durante requisições HTTP: a próxima faixa pode ser persistida enquanto a anterior aguarda confirmação. A drenagem é única por arquivo; somente confirmações do item de cabeça permitem avançar. Teste de concorrência incluído; resultado do novo CI pendente.

### Checkpoint — 09/12/2026, importador de Música por emissora

- Migration 008 e script `import-station-music.mjs` leem a cópia restaurada em transação somente leitura por páginas, validam estação/proprietário, preservam todas as linhas e IDs de histórico, curiosidades, bloqueadas e catálogo compartilhado em arquivo lógico transacional no destino. Projetam histórico canônico e legado sem inventar início de reprodução, mantêm bloqueadas fora da visualização sem apagar originais e priorizam o catálogo compartilhado como na fonte atual. Prévia padrão; aplicação requer base local vazia para Música, vínculo explícito e catálogo compartilhado disponível; dados incompatíveis interrompem aplicação. Histórico local agora lê as duas projeções. Nenhuma consulta à nuvem ou aplicação de dados reais realizada.
- Teste de importação sintética e migrations integradas ao provisionador e CI. Aguardam resultado. A prévia real, paridade com o backup restaurado, reconciliação de históricos legados próximos, edição de curiosidades/bloqueadas e integração do HMD seguem pendentes.

### Checkpoint — 09/12/2026, reconciliação de histórico musical e retomada

- O build de `bbf2c766` aprovou os quatro workflows, incluindo a captura concorrente. API de Música aceita replay histórico explícito por principal autenticado: um play anterior ausente pode ser registrado sem retroceder o estado ao vivo; duplicidade por início e identidade é verificada contra registros importados. Um conflito real permanece bloqueado, sem sobrescrever a linha. O recibo inclui o início da operação aceita, separado do estado ao vivo, para validar a fila. Réplica mantém ordem temporal das últimas 50. Testes novos em CI aguardando execução.

### Checkpoint — 09/12/2026, execução nativa da fila e IPC de Música

- O CI de `87d479d8` passou nos quatro workflows, inclusive importação sintética. Runtime nativo de Música agora coordena sessão, réplica, fila durável, retry exponencial, replay histórico e expiração de curiosidade. Captura fica desacoplada da confirmação de rede; conflitos preservam a fila e são explicitados no status. O IPC do Electron exige renderer principal confiável e safeStorage, nunca expõe token, só admite gravação de principal autenticado e encerra sessão no logout/fechamento do renderer. A ponte é opt-in e não foi ligada à interface/automação de produção. Teste sintético do runtime incluído em CI; aguarda execução. Falta usar a ponte no leitor real e no formulário existente, testar arquivo de automação, autenticação operacional e LAN física.

### Checkpoint — 09/12/2026, leitor real no perfil isolado de Música

- Os quatro workflows de `83c85d37` passaram. Adicionado modo `HOUSEMIX_HOMOLOGATION_DOMAIN=music` ao instalador isolado existente: reutiliza leitura de arquivo nativa do HMD, parsers XML/TXT Jornal FM/MediaTouch Cultura FM, login local, fila e WebSocket. Renderer não usa Supabase; origem externa segue bloqueada no perfil. Leitor revalida arquivo a cada 1,5 s e por evento, deduplica observação persistida, não sobrepõe leitura, retém candidato se a gravação local falhar, não depende de confirmação de rede. Imagens remotas deliberadamente não baixadas. Perfil exige configuração explícita e autenticação, operação normal do HMD preservada. UI de homologação mostra estado, fila, erros e 50 últimas. Não substitui a interface normal nem integra vMix/Player. Testes do parser e retomada incluídos no CI, ainda pendentes; instalação Windows, fonte real e piloto físico continuam obrigatórios.

- Ajuste preventivo: o leitor trata resposta nativa sem conteúdo como ausência de amostra, e não recria uma reprodução a partir de arquivo anterior à última observação confirmada. A tipagem do IPC admite conteúdo opcional; normalização antes do parser evita essa incompatibilidade.

### Checkpoint — 09/12/2026, recepção de Música em LAN privada

- Música pode usar o listener TLS privado somente com flag independente e autorização LAN existente. A lista permite leitura, sessão e WebSocket autenticado; gravação/replay de Música, enrollment e provisionamento não são expostos em LAN. Cliente secundário usa pin de certificado e recusa publicação mesmo com credencial de principal em endereço remoto. Eventos pós-commit notificam ambos os listeners. Teste TLS sintético verifica rotas, autenticação, isolamento de Programas e ausência de escrita remota. CI pendente; LAN física não executada.

### Checkpoint — 09/12/2026, XML de Música para vMix no perfil isolado

- O snapshot confirmado gera `musica.xml` com os cinco campos existentes do feed reduzido, sem requisições externas. Escrita serializada e atômica, rejeita cursor antigo, não repete conteúdo idêntico, escapa XML e limpa curiosidade após TTL. O destino permanece no perfil de homologação, separado do XML operacional, e o caminho/status aparecem na tela. Arte em branco até existir cache PNG local verificado. Nenhum arquivo real do vMix é modificado. Testes de contrato e arquivo incluídos no CI; ensaio físico ainda pendente.

### Checkpoint — 09/12/2026, catálogo e pendências locais de curiosidades

- Migration 009 adiciona versão otimista ao catálogo e histórico imutável de alterações com texto anterior, novo, operador e operação. API autenticada pagina catálogo e músicas sem curiosidade a partir de todo o histórico e registros pendentes originais, excluindo bloqueadas e já conhecidas; total não depende das últimas 50. Edição local exige principal ativo, permissão de operador, versão esperada e recibo idempotente. Se a faixa editada ainda está no ar, novo texto e evento Realtime são gravados na mesma transação, sem alterar o histórico. Nenhum acesso externo, remoção ou mudança em produção. Teste PostgreSQL expandido; CI e integração com interface/importação Excel permanecem pendentes. A normalização SQL deve ser comparada com a normalização JS em dados reais antes de liberar.

### Checkpoint — 09/12/2026, interface local de curiosidades no piloto

- Os quatro workflows de `dca7f95d` passaram, inclusive XML de vMix. Catálogo e lista de pendências foram ligados ao IPC autenticado e à interface de homologação, com paginação, total, preenchimento e edição versionada. Mantém a mesma operação quando confirmação é incerta, sem limpar ou alterar a solicitação. Máquinas secundárias podem ler pelo transporte TLS opt-in, sem gravar. O módulo normal `InfoMusicSection` e a importação Excel ainda não foram trocados; nenhuma publicação operacional. Testes nativos de autorização ampliados, novo CI pendente.

### Checkpoint — 09/12/2026, edição local de palavras bloqueadas

- Migration 010 mantém termos originais, adiciona estado ativo/inativo e versão, e registra cada alteração sem excluir linhas. API de consulta/edição usa autorização, idempotência e controle de concorrência. Bloquear a faixa em execução limpa o estado público e curiosidade no mesmo commit do evento Realtime; não apaga histórico. Desativar um bloqueio não ressuscita uma faixa antiga, mas permite a próxima reprodução. Consultas de pendências e de catálogo ignoram apenas termos ativos. Testes integrados ampliados. Interface e CI ainda pendentes.

- Bloqueadas ligadas ao IPC e perfil isolado: consulta paginada, adição, desativação/reativação com versão e reenvio da operação exata se o recibo se perder. Leitura autenticada LAN e escrita apenas principal em loopback. A interface original e as imagens de exceção ainda não foram migradas. Teste nativo de permissões ampliado; CI pendente.

### Checkpoint — 09/12/2026, importação Excel local de curiosidades

- API de lotes até 20 linhas usa transação e recibos por operação, recusa escrita de secundário, ignora bloqueadas e já cadastradas inclusive variações de acento, nunca sobrescreve curiosidade existente. O piloto reaproveita o parser Excel atual, mostra prévia e progresso, envia lotes limitados a 60 KB e retoma somente o lote sem confirmação usando os mesmos IDs. Reimportação após reinício não duplica registros já gravados. Testes de PostgreSQL e recuperação de lote incluídos no CI; ainda não há integração no módulo normal nem teste com planilha real. Nenhuma consulta à nuvem.

### Checkpoint — 09/12/2026, integração candidata no módulo Música do HMD normal

- Os quatro workflows de `56b209b6` passaram. O Dashboard normal escolhe autoridade de Música pela configuração nativa antes de iniciar leitura/upload legados. Modo local exige aprovação explícita, ID da estação original e slug; erro ou estação divergente não cai para Supabase. Painel local já desenvolvido é montado dentro do módulo existente e permanece montado ao fechar/minimizar. Login local ainda é exigido. API de binding comprova vínculo de importação com estação/slug antes de ativar o runtime. A saída operacional musica.xml é exclusiva do writer nativo após aprovação; a rotina antiga não pode sobrescrevê-la nem baixá-la. Sem ativar flags, produção conserva comportamento anterior. Não foi feita importação real nem instalação física. A interface usa painel local candidato, ainda não reproduz todos os controles/arte do formulário original. Demais XMLs, mini-player, autenticação geral offline, licenciamento e contingência continuam pendentes. Testes de seleção de autoridade incluídos no CI.

- Mini-player do HMD candidato recebe somente projeção local em memória, vinculada à emissora, com limpeza no logout/bloqueio e sem escrever cache global ou buscar capa na nuvem. Controles de reprodução permanecem ligados aos eventos do Player; metadados remotos e polling antigo ficam desligados quando autoridade local não é cloud. Player público/TV não foi alterado. Teste adicional de vínculo nativo recusa estação divergente antes de iniciar watcher ou aceitar escrita. Testes pendentes do CI.

### Checkpoint — 09/12/2026, entrada local independente da autenticação Supabase

- Adicionado perfil candidato de inicialização no próprio HMD normal (`HOUSEMIX_LOCAL_WORKSPACE_APPROVED=true`, junto às aprovações e credenciais locais existentes). Não monta App/AuthProvider de nuvem e bloqueia HTTP/WebSocket do renderer; API nativa continua iniciada. Música e Programas permanecem montados ao alternar módulos, com sessões locais independentes. Programas requer configuração do mesmo tenant e binding autenticado entre os dois importadores (IDs de estação/proprietário e slug). Sem criar token Supabase fictício. Não é substituição definitiva do dashboard: só expõe dois módulos e desativa tarefas remotas nessa entrada, inclusive atualizador. Flags permanecem desligadas; licenciamento offline, continuidade de captura após expiração de sessão, demais módulos e homologação instalada ainda obrigatórios. Testes CI de binding negativo/isolamento incluídos; novo CI pendente.

### Lote consolidado — 09/12/2026, backup independente, Gateway e continuidade de sessão

- Base remota `50244a9a`: quatro workflows concluídos com sucesso. A publicação deste lote é única, sem reescrever os 35 commits anteriores. Não foi possível inspecionar ou testar a árvore Windows local; o trabalho usa exclusivamente a branch da PR #382, sem alterar stashes, banco ou produção.
- Backup: ciclo diário local com recibo HMAC, verificação do arquivo AES-GCM, exclusão mútua, capacidade de disco e cópia opcional verificada do último arquivo para destino previamente montado, com limite explícito de bytes e sem sobrescrever os arquivos. Uma falha do destino não impede novo backup local. Dois testes locais de orquestração passaram com arquivos sintéticos, incluindo indisponibilidade do destino e orçamento zero. Não equivale a replicação contínua, restauração de contingência, provisionamento seguro de chaves ou agendamento instalado.
- Gateway: projeção estritamente pública de Música, espera por evento no servidor local, publisher de saída HTTPS e receptor loopback com assinatura Ed25519, persistência, cursor e geração configurada, validade e rejeição de rollback. Um teste local de protocolo passou; testes HTTP/PG incluídos no CI. O receptor candidato não está implantado e ainda não é consumido pelo Player/HMO. Não constitui controle de autoridade A/B/C; não há promoção automática nem alteração de tráfego de produção.
- Sessão primária: renovação opt-in a cada 30 min, somente para sessão ainda válida e dispositivo principal/operador ativo, sem salvar senha nem ressuscitar sessão expirada/revogada. Teste integrado de permissão acrescentado. Ainda falta serviço de captura independente de sessão, licença offline, recuperação de contingência, Super Admin, Gateway completo e demais domínios. Todo o lote fica desativado por padrão e não altera o comportamento de produção. Testes completos de CI e equipamentos físicos permanecem pendentes.

- Recuperação de backup: acrescentada restauração exclusivamente em database novo `housemix_restore_<32hex>`, sem limpeza, verificando recibo e GCM antes da primeira escrita, streaming para pg_restore da mesma major, transação única e nova autenticação do arquivo durante leitura. A CLI exige outro cluster loopback e aprovação explícita; valida destino vazio/sem conexões e tenant/FKs/índices após restore. Nunca promove automaticamente, e base parcial após falha deve permanecer isolada. O teste CI de paridade usa a nova implementação em banco descartável. Gateway HTTP também foi exercitado localmente com reinício e rollback; quatro testes Node locais passaram, hashes dos cinco arquivos testados conferidos. PostgreSQL e código integrado ainda dependem da validação CI.

### Lote consolidado — 09/12/2026: Players, painel de autoridade e comutação controlada A/B/C

- Base `857d87ad`: quatro workflows aprovados. Um único envio para este lote. Sem acesso ao Windows ou TV física, não foi possível validar árvore local, instalação ou recepção em hardware. Nenhuma flag ativada, servidor provisionado, banco real alterado ou deployment executado.
- Migration local 011 cria fence persistente opcional por emissora, com bloqueio de gravações de Programas, Música, catálogo, mídia e outbox em transação. CLI inicializa A mediante aprovação explícita, congela a origem, calcula digest por linha de todos os domínios cobertos e emite prova Ed25519. Destino restaurado congelado precisa comprovar igualdade de digest e assinar prontidão. Gateway de autoridade verifica ambos, registra geração monotônica e emite autorização vinculada à chave de destino. Ativação local revalida assinatura, chave, geração e digest. Retorno a A segue a mesma transição. O gateway não promove por simples perda de conexão; quando o principal está inacessível, o fluxo emergencial separado exige recuperação isolada, prova assinada do destino, atestação humana de isolamento físico e aceite explícito da janela de perda potencial. Não prova que o servidor antigo está fisicamente isolado e não deve ser usado sem essa confirmação. Não equivale a failover transparente, não abrange módulos ainda não migrados, nem instala réplica B/C automaticamente.
- Gateway multiemissora independente, persistência por tenant, SSE de música pública e leitura GET, ingestão assinada e seleção de autoridade por estação, credencial administrativa separada do Supabase. SuperAdminHeader oferece diálogo opt-in, consulta todas as estações provisionadas, seleção individual e autorização de troca somente com provas assinadas. Não é botão de alternância irrestrito: exige operação de preparação nos hosts. A autorização em lote aceita provas planejadas por estação e registra resultados individuais; não é transação distribuída atômica e não promove sem prova. Interface principal de administração ainda depende do login atual; endpoint de contingência é independente. Chaves, credencial, proxy HTTPS, ACL, instalação e recuperação do serviço precisam ser provisionados.
- Web, mobile web, OTT/Nexo Preview usam o hook existente de Smart Sync com fonte exclusiva Gateway para emissoras selecionadas por build, SSE e reparo limitado; não disputam com a assinatura musical Supabase anterior. TV nativa tem caminho opt-in por build, GET por HTTPS público, wake SSE sem token Supabase, verificação de emissora e geração e limpeza na transição. Estado de BREAK explícito leva horário e duração para o contrato público; faixa bloqueada permanece vazia. O áudio e as rotinas Smart Sync/Smart Break existentes não foram substituídos. Bootstrap/canais, autenticação, interatividade, histórico público, mídia e outras funcionalidades do Player ainda consultam as APIs atuais; não declarar independência integral do Supabase. Nenhuma APK produzida ou homologada nesta execução.
- Testes de contrato TS, provas/fence PostgreSQL sintético e restauração criptografada em dois bancos descartáveis com gravação exclusiva no destino adicionados ao CI. A validação física de dois bancos, restore e medição de latência, a implantação segura do Gateway e a paridade de todos os módulos seguem necessárias antes de liberar. Não fazer merge/ativação em produção apenas porque CI está verde.

- Adicionada rota de administração independente `/housemix-contingencia` (HTTPS e flag explícita), sem AuthProvider Supabase. O backend exige credencial administrativa independente. A preparação emergencial exige releitura autenticada do arquivo cifrado e recibo de restore correspondente ao nome staging; ainda exige confirmação física e avaliação humana, não garante RPO zero. O CI inclui ensaio de Gateway HTTP multiemissora, reinício, isolamento de chaves, transferência A→B e emergência B→C; os resultados devem ser consultados no workflow deste commit. Não houve teste local ou implantação física neste lote.


### 14/12/2026 - Nexo Player TV R30 (0.1.80-r30-preview)

- Base main 07c60b94f e fontes 8ae14468a. Indice Git separado da arvore offline ec0188b5f. Revisados dez stashes. Recuperado nexo-preview/lab e preservado carregamento opcional em main.cjs. Sem backups ou binarios de build.
- firetv/native-tv compartilhado por Positiva e Interativa, workflow Compose serializado, tvNowPlaying.ts e teste de concorrencia SSE/HTTP. Sem transportar a migracao offline.
- Verificados 127 hashes de entrada, equivalencia das fontes apos normalizar espacos e fins de linha, git diff --check e sintaxe JS do lab. Nove testes locais passaram (chat, musica, polling). Sem regressao observada nesse recorte.
- Pendentes CI dos dois APKs, Preview HTTP 8080 e homologacao fisica por cliente. Paridade visual e desempenho ainda sem certificacao.

### 14/12/2026 - PR #384, launcher Interativa

Base a4d7248e0. Restaurado native_tv_tile.png da Interativa a partir de native_tv_launcher.png original. Validados formato PNG, recurso unico e dimensoes 1280 x 720 de tile e banner nodpi em Positiva e Interativa. CI Compose e teste fisico pendentes no momento do commit. Sem alteracoes no House Mix.

## 16/12/2026 - Player Web R30, rodada 10
Base local ec0188b5f, proposta sobre 525d56620. src/components/player, src/pages/Player.tsx, src/pages/player, PairPage, houseMixSchedule e localListenerPoll, docs/PLAYER_WEB_R30 e scripts/audit-player-r30.mjs. Ajustada consulta por nome em R30Port.test.tsx e atualizado invent?rio. TypeScript, 314 testes Vitest, 4 de ?udio Node, auditoria e build dist passaram na ?rvore local. Sem regress?es detectadas nesses testes. Pendentes CI da sele??o, aparelho e valida??o das RPCs em ambiente integrado. Sem migra??o ou escrita no banco.

## 16/12/2026 - Nexo Mobile R18
Base local ec0188b5f. Seleção Mobile sobre main 762e4406a conferida no GitHub. Preservados os arquivos de outros produtos e as edições offline de PromocoesPage na árvore local.
App, PairPage e CSS da rodada, PairRegistration, PairOfficialChat, PairSocialVisual, PairAttention.test, mobileLivePlaylist e teste, PromocoesPage e migrations 20261216160500, 163000, 202332 e 202427. Inscrição por evento único de 2,5 pontos, consulta por emissora no HMO, Friends com eventos reais, leitura por avatar e ajuste da cadência HLS após travamentos no Chromium.
TypeScript, build dist e suíte Vitest local aprovados. Em 8080, PairPage-Bl76UgWr.js com hash igual ao dist. Chrome isolado, Positiva FM, visitante, notícias com texto e cópia/reabertura do link, redirecionamento Google, PiP arrastado e restaurado com 50 s de amostras de vídeo em progresso, áudio avançando até 19 s. Sem regressões detectadas nesses cenários. PostgreSQL em memória com fixtures locais para inscrição, repetição, visitante, expiração, isolamento, lista, publicação e RLS de interações. Supabase de produção consultado apenas para metadados.
Pendentes backup verificável, aplicação e validação integrada das migrations, HMO e dois ouvintes reais, login Google até a sessão, compartilhamento nativo e aparelho físico. Push e deploy retidos até aceite integral. Sem alteração no banco de produção.
