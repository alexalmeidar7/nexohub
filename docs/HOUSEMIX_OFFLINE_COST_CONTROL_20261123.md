# HMO + HMD — cost-control/offline-first delivery (2026-11-23)

## Verified incident
- Supabase project remained ACTIVE_HEALTHY, but the gateway rejected auth and Realtime with HTTP 402.
- Organization Pro plan hit Egress and Edge Function quotas with Spend Cap enabled.
- In a three-hour sample, gateway showed repeated reads of `/storage/v1/object/list/xml-files`, `/rest/v1/user_settings`, `/rest/v1/programas`, etc.

## Changes in this PR
1. HMO/Desktop Supabase browser client: deduplicate identical in-flight reads and keep an 8-second tenant-and-authorization-scoped cache of selected stable SELECTs, plus 30-second list-cache for `xml-files`. Writes invalidate their corresponding read cache; no auth, RPC, or failed request is cached.
2. HMD: coalesce realtime bursts and change periodic XML refresh from 15s to 60s. Realtime-triggered updates remain immediate; a minute-boundary safety refresh remains.
3. Offline HMD backend: additive local-only account/session schema, scrypt verifiers, device-scoped login/logout endpoints and tests in the isolated local API. These are foundations **not wired into the production Electron UI**.

## Non-negotiable boundaries
- Nothing is automatically migrated or modified in the production Supabase database.
- Do not disable tenant checks, invent Supabase sessions, duplicate raw passwords, or ship service_role keys into Windows clients.
- The local PostgreSQL prototype remains bound to loopback; LAN remains hard-disabled until HTTPS, pairing and network-access tests are complete.
- Offline operation must be verified across login, full module CRUD, multiple stations, crashes, service restart, local backups, and cloud reconciliation before claiming 100% offline.

## Remaining to reach the target architecture
1. Authenticated nightly roster sync by a *single station server* with local-authorization fallback whenever offline; local administrator can revoke immediately. Design and test conflict/revocation rules.
2. Durable local station application data, conflict-safe change journal, bootstrap and Electron renderer integration for all modules.
3. Secure station-local API over HTTPS on a configured LAN IP, station device enrollment and a standby backup.
4. Single upstream writer per radio; idempotent, incremental, backoff-protected HMO/HMD sync with outbound budget limits.
5. Move repeated XML generation and on-air reads to the local station server wherever applicable; reduce external Edge Function polling from vMix/scene viewers.
6. Full end-to-end tests without DNS/Internet and measurable usage reports before production cutover.

## Tests
Run `bunx vitest run src/integrations/supabase/requestBudget.test.ts src/lib/desktopXmlRefresh.test.ts`, `node --check infra/offline-first/api/server.mjs`, and `node --test infra/offline-first/api/tests/local-operator-password.test.mjs`. API+Postgres integration must be run in isolated disposable CI before using customer data.

## 08/12/2026 — Operação emergencial, primeira etapa

Base local `bafed598f` na branch `consolidacao/housemix-lotes-01-10`. O conector confirmou NexoHub Produção e a versão ativa 11 de `serve-xml-vmix-live`, com `ensureVmixPngUrl` e upload com sobrescrita no bundle publicado. Ainda falta correlacionar as demais funções e versões dos clientes com os manifests de deploy. As outras observações de código abaixo descrevem a árvore local.

### Egress medido

A amostra móvel de 24 horas consultada em 08/12 registrou 4.754.800 entradas de gateway, 1.178.088 entradas em `function_edge_logs`, 716.193 em `storage_logs` e 7.053 em `realtime_logs`. Cada contador representa entradas da fonte, com sobrerrepresentação ou sobreposição possível. Os 7.053 logs de Realtime não representam mensagens faturadas.

Em GET bem-sucedidos (200/206) de `/storage/v1/object/public/xml-files/`, agrupados pelo primeiro segmento após o bucket, a soma de `Content-Length` apresentou os seguintes valores. O cabeçalho não mede bytes faturados, conexões interrompidas ou respostas sem tamanho declarado.

| Caminho | Estado CDN | Requisições | Bytes declarados |
| --- | --- | ---: | ---: |
| vmix-live | HIT | 1.839 | 9.537.265.070 |
| vmix-live | MISS | 394 | 2.032.140.804 |
| broadcast | HIT | 2.248 | 1.036.115.529 |
| broadcast | MISS | 588 | 292.617.213 |
| vmix-geral | HIT | 101 | 276.123.448 |

Um único PNG de `vmix-live` respondeu 8 GETs HIT que somam 54.979.320 bytes declarados. Isso estabelece uma prioridade verificável no bucket, sem extrapolação para os 2.110 GB sem cache da fatura. A consulta ao recorte histórico de 02/12 falhou no back-end. Para reconciliar a fatura de 23/11 a 03/12 ainda são necessários os totais diários por serviço da organização, o relatório CDN e uma captura amostral por cliente para identificar os solicitantes efetivos. [Medição de Egress do Supabase](https://supabase.com/docs/guides/platform/manage-your-usage/egress)

### Inventário inicial de módulos

| Área | Fluxos presentes na base local e validação pendente |
| --- | --- |
| House Mix Online | Cache curto do SDK em `requestBudget.ts` para leituras selecionadas, com chave vinculada à autorização. Medir montagens simultâneas e leituras fora desse wrapper. |
| House Mix Desktop | `App.tsx` monta `DesktopLocalMediaSync`. PNGs e XMLs persistem no disco. Realtime dispara atualizações e a reconciliação geral tem cadência de 15 min. O protótipo de API offline em loopback é distinto da interface distribuída. CRUD offline, revogação, fila e reconciliação precisam de integração e teste. |
| Locutor | Módulo dedicado, com dados de interatividade, roteiros e música derivados de fontes remotas e locais. Medir a simultaneidade com o HMD e a atualização sem HMO aberto. |
| Player Web, TV, mobile e Nexo Preview | Auditar sessões reais por dispositivo e emissora. Separar catálogo público, audiência, chat, enquetes, batalhas, login, pareamento e mídia. A última verificação da rota OTT no Preview está registrada na continuidade. |
| Cenários horizontais, verticais e interativos | `CenarioTela` e `CenarioTelaFull` consultam `public-cenario-data` com timestamp e mantêm fallback de música separado. Existem também presenças e relógio local. Medir assinaturas e sobreposição antes de mudar a cadência. |
| vMix Control e automações | Ponte com status, fila e resultado remotos. XML e imagens também chegam por arquivos locais. Correlacionar pollers externos, ponte e consumidores do diretório local. |
| XMLs, previsão e logos | Onze feeds na sincronização geral do HMD, além da rotação local de logos. Roteiro, geral, batalha, quiz, logos, cenários e vMix Live compartilham a materialização PNG. Verificar fontes XPath, horários e clientes externos antes de alterar URLs. |
| Música no Ar, Smart Sync, Smart Break, Smart Background, Smart Buffer e ADS | Preservar latência e regras de reprodução. Medir origem das capas/backgrounds, segmentos, mudanças de música, anúncios e dependências do relógio. O evento de música no HMD ainda aciona a reconciliação geral de XMLs. |
| Agenda, programas, participantes, citações, promoções e ticker | Mapear leituras autenticadas, janelas temporais e quais mudanças exigem distribuição remota. Programas e agenda já aparecem no orçamento de leituras do SDK. |
| Enquetes, batalhas, roteiros e chat | Preservar votos, atualizações remotas e rotas públicas. Medir consultas repetidas de listagem e dependências dos XMLs antes de modificar assinaturas ou payloads. |
| Relatórios, audiência e redes sociais | Mapear coleta em segundo plano, jobs e telas. Confrontar histórico de execução com volume de API e dados retornados. |
| Autenticação, Storage, Edge Functions e Realtime | Aplicar a mesma janela de medição por tipo de cliente. Manter validações de acesso e agrupar bytes por rota, origem e estado CDN. |
| RPCs, triggers e cron | Mapear funções e agendas pelas migrations e catálogo de produção. Cruzar chamadas reais com os fluxos consumidores antes de decidir consolidação. |

Este inventário é uma triagem. Frequências e bytes por cliente, duplicação de assinaturas, latência ao vivo e dependências completas por módulo ainda precisam de medição operacional.

O catálogo de produção, consultado em transação somente leitura, confirmou quatro jobs ativos. Audiência roda a cada 15 minutos. Social, monitor de música e atualização do XML de clima rodam a cada minuto. A execução agendada de clima e as leituras externas do XML são caminhos distintos e precisam de medições próprias.

O build local também apontou três chunks acima do limite de aviso do Vite (aproximadamente 12,17 MB, 4,21 MB e 1,23 MB antes de compressão). É necessário identificar a hospedagem e a frequência de download desses assets antes de atribuir qualquer parcela desse tráfego ao Supabase.

### Mudança e piloto

- A materialização Edge conserva os nomes de objetos, o PNG e o cache HTTP existentes. Leituras simultâneas do mesmo item no mesmo processo compartilham a tarefa. O cache em memória tem limite, falhas de listagem não disparam conversão e uploads não sobrescrevem o objeto existente.
- No Desktop, chamadas simultâneas para a mesma emissora, categoria, URL e modo de atualização compartilham o download. A leitura posterior reutiliza o arquivo persistente. As respostas 402/429 encerram a sequência imediata de retentativas daquele XML e a sincronização mantém o último XML válido.
- A equivalência local do teste Edge é dez chamadas frias concorrentes com um item ausente. O fluxo anterior iniciava dez listagens e, com respostas simultâneas vazias, dez conversões e uploads. O teste do novo fluxo mediu uma operação de cada tipo. Isso representa 90% menos operações nesse caso isolado. Instâncias distintas e clientes distintos continuam podendo pedir o mesmo arquivo.
- Piloto em uma emissora com HMD/vMix e um consumidor XML externo. Comparar janelas com o mesmo número de telas e eventos, incluindo `HIT`, `MISS`, mudanças de arte, latência e 402/429. Exercitar reinício, perda de rede e recuperação. A reversão consiste em reinstalar o binário anterior do piloto e, se a Edge revisada tiver sido publicada, republicar o artefato Edge anterior. O esquema e os objetos já existentes independem dessa reversão.

## 08/12/2026 — Continuação, etapas 2 a 5

### Recorte histórico e priorização por bytes

Em 03/12/2026, de 00:00 a 00:00 do dia seguinte no horário de Brasília, o gateway registrou 5.342.952 entradas. Para GET 200/206 no bucket público `xml-files`, o recorte histórico retornou:

| Prefixo | HIT (bytes declarados) | MISS (bytes declarados) | GETs MISS |
| --- | ---: | ---: | ---: |
| vmix-live | 5.839.494.355 | 2.943.105.212 | 536 |
| broadcast | 616.732.876 | 410.352.351 | 815 |
| vmix-geral | 435.304.492 | 53.232.944 | 14 |
| vmix-roteiro | 267.174.595 | 39.439.834 | 12 |
| vmix-batalha | 55.172.440 | 13.793.110 | 2 |

Na amostra móvel posterior, o agrupamento dos caminhos 200/206 sem `HIT` confirmou `vmix-live` (2,05 GB), `broadcast` (0,29 GB) e operações de objeto de `xml-files` (26,18 MB) como os maiores grupos por bytes declarados observados. `programas` teve cerca de 700 mil requisições, mas só 40 mil com tamanho maior que zero nesse recorte. Contagens de chamadas, headers observáveis e egress faturado são medidas distintas. Faltam totais históricos por serviço da organização e bytes efetivos para respostas sem o cabeçalho.

Em 02/12, o mesmo agrupamento indicou 3,04 GB para `xml-files/vmix-live` e 0,45 GB para `xml-files/broadcast` em respostas sem `HIT`. O conector retornou resultados vazios para o mesmo filtro em 23, 26 e 29/11. Esses dias permanecem sem cobertura confirmada.

### Inventário dos XMLs no código

| XML ou produtor | Fonte, consumidores e cadência necessária |
| --- | --- |
| `serve-xml-tempo`, `update-weather-xml`, estáticos `public/**/tempo.xml` | Job atualiza snapshots por emissora, leitor baixa de `xml-files`, página de clima/vMix/HMD consomem o XML. Aliases de runtime e endpoints permanecem disponíveis. Cache Edge de até 10 s em respostas bem-sucedidas, sem mudar o cron de um minuto. |
| `serve-xml-roteiro-estudio`, `roteiro-xml` | Programas, roteiros, relações de operador e assets. HMD persiste roteiro.xml. Rotas legadas de exportação mantêm as respectivas formas XML. Conferir mudanças de estúdio, horário, mídia e XPath no piloto. |
| `serve-xml-enquete`, `serve-xml-quiz`, `serve-xml-batalha` | Consultam tabelas de agenda separadas e dependem de mudanças remotas e janela local. Quiz e batalha também materializam arte. HMD e rotas públicas continuam aceitando as URLs existentes. |
| `serve-xml-logos` | Seleciona logos por estação e programação. HMD tem rotação local e a rota pública usa materialização PNG. Mudanças de marca e transições agendadas precisam ser vistas no vMix. |
| `serve-xml-geral` | Agrega programa, equipe, interatividade, roteiro, curiosidades, notícias, configurações e Storage. O proxy Vite em dev também resolve logos e pode consultar o feed de logos. Evitar cortar fan-out até comparar a saída e os consumidores legados. |
| `serve-xml-broadcast`, `serve-json-broadcast`, `trigger-broadcast-aseguir` | Programa atual, próximos eventos, equipe, logos, música, XML de terceiros e pulsos. O HMD compartilha a leitura HTTP idêntica em voo. Um disparo A Seguir aguarda uma leitura anterior e faz a sua própria quando esta começou antes do disparo. O vencimento continua local. |
| `serve-xml-cenarios-estudio` | Programas, grupos de cenário, TVs e artes. O HMD dispõe de dados locais de programação e imagens, com reparo periódico e atualização por eventos. |
| `serve-xml-tclock-shows` | Programas, operadores, configuração e Storage. Consumidor TClock depende de horário e virada de programa. |
| `serve-xml-vmix-live` | Programas, locutores, logos, configurações, histórico de música e PNGs públicos. Principal prefixo visível por bytes declarados sem HIT no recorte. Preservar o formato e a qualidade do PNG antes de alterar a distribuição remota. |
| `musica.xml`, `music.xml`, `musica-agora.xml`, `local.xml`, `apenas-xml.xml` | Variantes públicas, arquivos estáticos históricos e caminhos de entrada/saída do Desktop, backend e proxy Vite. A disambiguação depende da implantação e da URL original do consumidor. |

O inventário cobre os produtores XML Edge e suas principais entradas e saídas na árvore atual. Cadência física por estação, consumidores externos sem identificação, rotas publicadas e bytes por feed ainda requerem telemetria e validação operacional.

### Operação local e observação

- O hook de cenários de estúdio compartilha uma leitura por emissora e instância de página, mantendo o ciclo nominal de 8 s e o último estado válido. Os consumidores públicos horizontais/verticais e interativos possuem caminhos adicionais que continuam candidatos à consolidação.
- No teste isolado de clima, quatro respostas para duas emissoras exigiram dois downloads de Storage. O fluxo anterior baixava o objeto uma vez por chamada Edge. Esse cache atua dentro de uma instância e ainda entrega quatro respostas HTTP.
- Eventos exclusivos de Música no Ar no HMD refrescam quatro XMLs dependentes em lugar dos onze feeds gerais. O timer de reparo, a reconexão e as mudanças de configuração continuam solicitando os onze. Os testes exercitam a união de solicitações parciais e a prioridade da reconciliação completa. A passagem de 11 para 4 é a contagem de feeds do caminho nominal por evento, separada de retentativas e do consumo total.
- Os clientes Supabase compartilhados por HMO, HMD e Player, e os XMLs diretos do HMD, agregam métricas em memória por rota. Para inspecionar no console do cliente: `window.addEventListener("nexohub:consumption-snapshot", e => console.table(e.detail.routes), { once: true }); window.dispatchEvent(new Event("nexohub:consumption-request"))`. O snapshot conta requisições, erros, bytes declarados, ausência do cabeçalho, hits locais e joins simultâneos. O estado é por instância, reinicia com a página e não coleta mensagens WebSocket, downloads nativos ou assets servidos diretamente pelo navegador.
- No Locutor, a interatividade consulta uma janela móvel de até 50 mensagens a cada 5 s e consulta resultados de enquete e batalha a cada 10 s, com fallback público. São cadências nominais do código, não contagens de produção. Um cursor incremental para o chat precisa conservar remoções/moderação e o contador de novas mensagens. O caminho existente fica como referência para essa comparação.
- O protótipo local mantém um journal em PostgreSQL. A API serializa a publicação por emissora, mantém checkpoint ao drenar uma página e permite espera opcional até 25 s por alterações confirmadas. A espera é autenticada, limitada e revalida o dispositivo antes de ler após a espera. Testar políticas por entidade antes de usar o journal para materializar registros de negócio.
- O transporte Windows inclui fila por dispositivo, protegida com DPAPI, gravação persistente e reenvio da mesma chave até confirmação. O lab permite confirmar perda de resposta simulada. Ainda falta ligar o transporte ao Electron, persistir checkpoints no consumidor e definir a autoridade e as regras de conflito do CRUD por domínio. Preservar os arquivos da fila e os checkpoints ao reverter o binário do protótipo.
- A API permanece em loopback. O gate de LAN exige estações distintas, provisionamento, TLS, firewall, testes de revogação e backup restaurável antes do piloto. O modo de espera por eventos da API local não constitui validação da LAN entre computadores.

## 08/12/2026 — Integração no Electron e telemetria do Player

- O consumidor real de `tempo.xml` no HMD publica o XML original, antes de converter URLs de imagens para arquivos locais. A fila nativa de clima do Electron é protegida com `safeStorage`, reenvia a mesma chave após perder a confirmação e usa o journal PostgreSQL existente. A estação secundária configurada pode reutilizar uma leitura recente e aplicar o mesmo fluxo local de publicação para o vMix. Sem snapshot apto, segue a leitura existente. A tela de previsão do Desktop reaproveita a cidade e o Locutor pode usar a temperatura local da mesma cidade como complemento quando a resposta completa ainda não está disponível.
- A configuração opcional lê `HOUSEMIX_WEATHER_API_URL`, `HOUSEMIX_WEATHER_STATION` e `HOUSEMIX_WEATHER_DEVICE_KEY` do processo nativo. O renderer recebe somente o resultado da operação permitida. Fora de loopback, o cliente exige HTTPS para endereço privado explícito e usa a validação de certificado do Electron. A API segue em loopback pelo gate do projeto. A chave é individual e ligada ao dispositivo inscrito, e o backend valida tenant e papel em cada operação. Desabilitar a configuração reativa o caminho padrão. Os arquivos de fila ficam no perfil do aplicativo e permanecem recuperáveis com a configuração original.
- Se a API ou o principal estiver indisponível, o host nativo e a fila retomam com espera progressiva. A estação pode continuar com o XML local existente e tentar a fonte remota no fluxo normal. A recuperação validada é por reconexão e reenvio. Promoção de um reserva e eleição entre computadores continuam pendentes.
- O chat web do Player mantém o Realtime e a consulta de segurança de 5 s. Eventos durante uma leitura pedem uma única nova leitura imediatamente após a conclusão, preservando a reconciliação de edições e remoções. Os demais canais de áudio, OTT, pareamento e Smart Sync continuam usando seus contratos atuais.
- O snapshot de consumo inclui frames SDK enviados/recebidos e reconexões em Dashboard/Player, além de tentativas de download de imagens nativas, bytes lidos, hits locais, joins e erros. O contador de frames inclui protocolo e não mede a unidade faturável do Supabase. Os bytes nativos medem o corpo lido no processo, não os bytes de rede comprimidos.
- No recorte de 01/12, o gateway registrou 2.049.718.220 bytes declarados de `vmix-live` em 374 GETs MISS e 266.933.503 de `broadcast` em 532 GETs MISS. O recorte de 30/11 não retornou linhas para o mesmo filtro. Permanecem pendentes os totais históricos da organização e a atribuição por serviço da fatura.
- Os cenários horizontais/verticais ainda consultam previsão e geocodificação completas. O XML de clima não fornece todos os campos usados nesses painéis, incluindo código meteorológico e vento máximo por dia. As rotas e os dados dessas telas continuam disponíveis pelo caminho existente.

## 08/12/2026 — Réplicas multidomínio, preflight LAN e chat

- O HMD usa a fila de clima também para `roteiro.xml`, `enquete.xml`, `batalha.xml`, `quiz.xml`, `cenarios-estudio.xml` e `tclock-shows.xml`. O principal publica XML portátil e validado por feed. Durante reparos periódicos, o secundário tenta reutilizar conteúdo observado há até 10 s, com espera local de até 600 ms quando o principal está concluindo a publicação. Mudanças imediatas de Realtime, alteração de configuração, reconexão e revisão continuam consultando a fonte atual. O fluxo existente localiza a arte e publica os mesmos arquivos para o vMix. `broadcast.xml`, `musica.xml`, `vmix-live.xml` e a rotação local de `logos.xml` conservam sua cadência e seus fluxos atuais. Conteúdo acima do limite, URLs de arquivo e XML inválido seguem pelo caminho existente.
- O HMD reutiliza imagens por URL entre categorias da mesma emissora. Os destinos mantêm suas categorias e um pedido de atualização forçada continua distinguível de uma leitura normal.
- O listener candidato é limitado aos dois endpoints de snapshots sob TLS, endereço privado atribuído, CIDRs, autorização por dispositivo e limites de conexão e requisições. A aprovação do piloto e a configuração da interface continuam pendentes. Loopback permanece como único servidor ativado.
- No chat Web do Player, `webChatRepairs` agora mede quantas leituras de reparo puderam ser comparadas e quantas encontraram alteração sem sinal Realtime durante a leitura. O indicador é diagnóstico e pode incluir alterações na janela de 24 horas. Ele não prova perda de frames. Mantida a cadência de 5 s até observar cobertura, revogação e recuperação reais.
- Em nova amostra móvel, `vmix-live` registrou 405 GETs MISS com produto de user-agent `node`, somando 2.113.049.764 bytes declarados. A classificação demonstra origem de cliente Node no recorte e ainda não identifica aplicativo, versão ou emissora responsável. `broadcast` somou 301.215.697 bytes declarados MISS na mesma investigação de prefixos. Cruzar com a telemetria do download nativo e com o relatório da organização antes de atribuir participação nos 2.110 GB.

## 08/12/2026 — Origem dos downloads de aproximadamente 5,22 MB

- Amostra móvel de 24 h, faixa de 5.170.000 a 5.270.000 bytes declarados. Foram 49 GETs de 31 objetos, total de 255.793.719 bytes, média de 5,22 MB decimais por resposta. Foram 43 HIT (224.491.012 bytes) e 6 MISS (31.302.707 bytes). Nenhum dos 49 GETs registrou Range ou Referer.
- Cruzamento de leituras do gateway e da Edge por token de IP calculado apenas para essa consulta, emissora e timestamp. Os 49 GETs tiveram `serve-xml-vmix-live` da mesma emissora e endereço em até 5 s antes. Junto ao produto de agente `node` e à leitura de URLs do XML pelo sincronizador nativo, isso aponta fortemente para o caminho HMD/Electron. IP compartilhado, como NAT da emissora, impede atribuição histórica a binário ou computador individual.
- A busca pela origem usou o hash truncado do URL produzido por `vmixPng.ts`. Os hashes não corresponderam às URLs atuais de programas, apresentadores, patrocinadores, snapshot musical nem ao cache de artista consultado. Os logs observam o objeto PNG, não seu URL original nem a tag do XML. O tipo exato de arte de cada um dos 31 objetos permanece pendente.
- Para o HMD, o feed aceita o opt-in `hmd_assets=1` e anota apenas capa musical e imagem de artista quando a origem é JPEG/WebP público, de tamanho explícito, do CDN Apple ou Deezer. O HMD reaproveita o PNG em disco ou converte a arte original localmente. Se a origem falhar, usa o PNG publicado. As anotações são removidas do arquivo local e chamadas públicas sem opt-in conservam o XML anterior. A busca pública de artista Deezer deduplica concorrência e guarda êxitos por 30 min.
- O fetch nativo dos PNGs recebe um produto de agente específico com a versão do Desktop e contadores próprios de requisições e bytes. Esses sinais permitem atribuir downloads em uma futura comparação após piloto autorizado. O lote ficou local, sem economia faturada medida.
