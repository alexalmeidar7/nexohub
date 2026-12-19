# House Mix Offline First — homologação de 17/12/2026

## Adendo R5 — integração do Nexo Backup

Regressão local com 326 testes Vitest, 61 testes Node e 42 arquivos de teste da API em laboratório. O teste de integração do executável Windows passou em modo de diagnóstico com HTTPS, histórico e chaves de laboratório. A busca pelo e-mail do titular foi verificada com PostgreSQL isolado. Os testes cobriram progresso inicial e incremental, expiração do atendimento, isolamento por cliente e recusa de desativação em uso.

Manter as ressalvas dos 17 grupos abaixo. Faltam a instalação no gerenciador de serviços com credenciais provisionadas, a partida após reinicialização, a validação dos caminhos de rede sob LocalService e o exercício físico de contingência. Um ponto de backup válido ou uma prova de atendimento recente não garante replicação transacional sem perda.

Base local `ec0188b5f` com alterações anteriores. **Não liberar o desligamento do Supabase.** Este pacote de evidências não instala programas nem contém bases, segredos, perfis ou ativos das emissoras.

## Critérios dos 17 grupos originais

| Grupo | Evidência disponível | O que impede o aceite |
|---|---|---|
| 01 Gateway | Testes de autoridade, receptor, isolamento e reinício | Implantação, reconexão e credenciais de ouvintes sem Edge Functions |
| 02 Realtime | WebSocket, cursor, heartbeat e replay locais | Cobertura dos módulos legados e medição de latência sob carga |
| 03 House Mix Online | Ponte local e catálogo operacional | Telas legadas, dependências de autenticação e dados embutidos |
| 04 Web | Painel de votação em Chromium | Inicialização completa, catálogo e sessão sem nuvem |
| 05 Mobile | Auditoria da entrada PairPage | Login, QR, reconexão e reprodução sem serviços Supabase |
| 06 TV e Preview | Teste do painel compartilhado | Pareamento novo, aplicativo completo, Preview instalado e aparelho físico |
| 07 Recursos inteligentes | Testes unitários da aplicação | Medir Smart Sync, Break, Buffer, Background e transições no piloto |
| 08 Interatividade | Enquete, Batalha e Quiz com credencial local prévia | Emissão da credencial, chat e participações de ponta a ponta |
| 09 XMLs e mídias | Dois feeds e imagem no Electron, importação com verificação SHA-256 | Inventário completo por emissora e ingestão no preset do vMix |
| 10 Super Admin | Mapeamento estático | Administração, autorização e auditoria independentes |
| 11 Plano A | Perfil local de teste, API e Electron reiniciados | Inicialização a frio de Windows, banco, Host e provisionamento |
| 12 Plano B | Reserva isolada | Host B real com dados reconciliados |
| 13 Plano C | Reserva isolada | Host C real com dados reconciliados |
| 14 Comutação | Promoção assinada A→B→C→A testada | Automação de falha real com isolamento do primário anterior |
| 15 Recuperação | Backup cifrado, digest e replay de Programas, ADS e Interatividade | Deltas dos demais domínios e reconciliação do acervo real |
| 16 Auditoria | Inventário de dependências e testes de isolamento | Requisições, bytes, cache e atraso em janelas equivalentes |
| 17 Homologação | Ensaios isolados sem produção | Piloto completo e aceite da emissora |

As entradas legadas incluem Painel, Previsão do Tempo, Cortes de Vídeo, Ouvintes, Sorteios, Relatórios gerais, Músicas Curtidas, Fãs, Shopping, Propostas, Configurações da Empresa, Configuração do Player, Chatbot, Site, Redes Sociais e Link na Bio. O vMix ainda usa React para decidir quando iniciar novos disparos. O processo principal termina os lotes LAN já recebidos, com até 128 ações. O teste nativo não aciona vMix real.

## Como interpretar o inventário

Execute `node scripts/audit-housemix-cloud.mjs` na raiz. O JSON lista arquivos, números de linha e caminhos de importação. As categorias se sobrepõem e podem incluir código opcional, comentários, tipos e APIs homônimas. A busca não resolve código gerado em execução nem comprova chamadas ou custos. O arquivo `src/lib/nexoTvPairClient.ts` ainda usa `tv-pair-redeem` e `verifyOtp`. O build geral também incorpora dados por `supabaseDatabaseSnapshot` e `stationParticipantesData`. Manter esse build restrito ao ambiente autorizado.

## Mídia de exportação já disponível localmente

O importador `infra/offline-first/api/scripts/import-station-programs.mjs` aceita `HOUSEMIX_IMPORT_STORAGE_MANIFEST` e `HOUSEMIX_IMPORT_STORAGE_MANIFEST_SHA256` em conjunto. Obter o digest por canal confiável da exportação autorizada. Não fornecer token de Storage neste modo. Manter origem, IDs e orçamento de bytes da importação. O limite de requisições remotas pode ser zero.

O manifesto JSON por emissora exige `ownerId`, `tenantId`, `stationId`, `origin` e `objects`. Cada objeto exige `key` do plano de exportação, `sha256` dos bytes, `bytes`, `mime` e `path` canônico de Storage público ou autenticado, sem query. Os arquivos ficam em `objects/<dois primeiros caracteres da chave>/<chave>` junto ao manifesto. O manifesto deve vir do exportador autorizado. O plano de download sozinho não comprova posse nem integridade.

O leitor confere escopo e integridade, sem recorrer à rede. Ausências e limites podem gerar pendências em `deferred`. Conferir também as referências não reconhecidas, os totais e os vínculos de cada domínio. A prévia não transfere arquivos. Não aplicar em produção com base nestes ensaios.

## Revalidação de 17/12/2026 após as 13h05 — piloto 1.0.3

Base ec0188b5f com alterações locais. Cada linha distingue o alcance dos ensaios da aprovação operacional. Nenhum grupo recebeu aceite físico. A suíte da API rodou antes dos últimos ajustes, com repetição dirigida dos testes de convite, agenda, autoridade e Gateway. Os instaladores gerados não foram instalados.

| Grupo | Evidência local | Falta validar ou implementar |
|---|---|---|
| 01 Gateway | Autenticação e recusa de reutilização de convite | Proxy e certificados da emissora |
| 02 Realtime | Replay WebSocket de música | Reconexão e latência por módulo na LAN |
| 03 HMO | Login, persistência de programa, cliente e imagem em laboratório | Paridade legada e boot do Windows sem WAN |
| 04 Web | Chromium com respostas controladas e JS conferido em HTTP | Pareamento de conta e Gateway ponta a ponta |
| 05 Mobile | Contrato de voto compartilhado | App, pareamento e segundo plano em aparelho |
| 06 TV e Preview | Painel OTT em Chromium | Mesma rota e build na Fire TV e Preview |
| 07 Smart Player | Catálogo, histórico e isolamento local | Sync, Buffer, Break, ADS e áudio em rede degradada |
| 08 Interatividade | Voto convidado, enquete, batalha e quiz | Sessão completa e chat em aparelhos |
| 09 XML e mídia | Dois XMLs e persistência de imagem | Hash dos arquivos reais e histórico completo |
| 10 Super Admin | Histórico assinado da autoridade | Permissões e paridade das funções administrativas |
| 11 A | Congelamento e conferência de digest | Isolamento físico do escritor |
| 12 B | Promoção controlada em laboratório | Replicação contínua e falha sob carga |
| 13 C | Promoção controlada em laboratório | Recuperação com réplicas defasadas |
| 14 Automático | Recusa de transição inválida | Exclusão mútua durante partição e comutação autônoma |
| 15 Recuperação | Backup cifrado e retorno controlado a A | Retorno automático sem lacunas ou duplicações |
| 16 Auditoria | Verificação de assinaturas no reinício e rejeição de adulteração | Reconciliação independente da origem atual |
| 17 Integração | API e Electron reiniciados em laboratório, disparo vMix controlado, ZIP e BAT verificados | Instalar em máquinas de ensaio, reiniciar sem WAN e testar vMix real durante atualização |

### Limites da conferência de dados

As exportações de 09/09/2026 às 18h40 UTC têm a mesma origem temporal. As 77 tabelas e 415 linhas coincidem. As cinco identidades de emissora coincidem, com 11 promoções e sete depoimentos também aninhados na segunda representação. Os metadados de armazenamento coincidem. Faltam os bytes das mídias para comparação integral. Há 74 programas e 162 apresentadores sem user_id. As 68 referências a apresentadores resolvem por ID sem comprovar a emissora proprietária. Não atribuir proprietários por inferência. As duas tabelas de comandos vMix estavam vazias. Validar com exportação autorizada atual, inventário de arquivos, vínculos de titularidade, históricos e deltas antes de qualquer troca.

Para o ensaio físico seguir [o roteiro do piloto](HOUSEMIX_PILOTO_FISICO.md). O ZIP requer servidor de ensaio provisionado. Conservar o Supabase operacional.

## 17/12/2026 — Offline First 1.0.3 R2, ec0188b5f e alterações locais
- Entrega de homologação artifacts/housemix-103-r2/House-Mix-Bloco2-1.0.3-R2-Homologacao-20261217-134524.zip com SHA-256 00A16EEA50507E08E56E31415C1496BC786B29A16A8A0B12796F63AF96A689FF. Reutilizados os dois binários 1.0.3 do staging original pelos hashes. Sem assinatura. scripts/package-housemix-bloco2.ps1, scripts/pilot-server.ps1 e docs/HOUSEMIX_PILOTO_FISICO.md adicionam S para preparar um perfil novo e R para iniciar o Host separadamente. Verificados o runtime, a validação de 29 migrations do provisionador principal, o ZIP e BAT com X e rejeição de instalação incompleta. Sem execução de S ou R contra perfil real, instalação, serviço automático ou reboot.
- infra/offline-first/api/scripts/sync-reserves.mjs e tests/sync-reserves.test.mjs implementam cópia recorrente dos lotes v2 de Programas para B e C, com recuo independente, verificação e retomada. Testados dois lotes, repetição, destino indisponível e caminhos sobrepostos. A origem precisa receber os lotes. Não há replicação contínua de todo o banco nem promoção automática.
- Revisão da matriz. Grupos 01 a 04 e 07 a 09 com regressão local de Gateway, sessões, replay, Electron, painel OTT controlado, música, interatividade e XML. Grupos 05 e 06 ainda sem aparelhos. Grupo 10 cobre autoridade, sem paridade do Super Admin. Grupos 11 a 15 cobrem cópia de diário e promoção controlada A/B/C/A, sem exclusão mútua validada em partição física. Grupo 16 com divergência de cobertura de mídia. Grupo 17 sem instalação e partida a frio. Permanecem limites de legado, contas dos Players, privacidade do build web, automações vMix e reconciliação descritos na matriz anterior.
- Regressão com 325 Vitest e 60 nativos aprovados. 39 arquivos de teste da API executados em PostgreSQL 17 isolado com 31 migrations, bloqueio externo no processo de testes e ensaio de reinício da API e Electron. Um aviso transitório de XML interrompeu o primeiro executor. Na repetição music-import falhou por depender de tabelas criadas por station-import. Ajustados tests/music-import.test.mjs e tests/station-import.test.mjs para validar os dois cenários. Ambos passaram juntos em novo laboratório, sem nova rodada global após os ajustes. Preview restaurado e hashes de HTML e oito JS conferidos em 8080.
- scripts/compare-housemix-exports.mjs confirmou 77 tabelas e 415 linhas equivalentes nas duas cópias de setembro. scripts/verify-housemix-media.mjs leu 308 arquivos de public e src/assets, 80.422.830 bytes. Dos 76 objetos com metadados, apenas um coincide por tamanho e ETag simples. 75 sem correspondência e 34 entradas de pasta sem prova de conteúdo completo. Não prova perda na origem. Exigir inventário autorizado e verificação de bytes, vínculos e deltas antes do corte. Produção preservada.

## 17/12/2026 — Offline First 1.0.3 R3

Candidato de laboratório. Regressão executada com API local, PostgreSQL temporário, Chromium e Electron. Os cenários de integração usam dados isolados. Não houve troca da fonte de dados de produção.

| Grupo | Evidência na R3 | Limite do resultado |
|---|---|---|
| 01 Gateway | Testes de autenticação, voto e autoridade | Falta integrar o login das contas reais dos Players |
| 02 Realtime | Replay de eventos, reconexão e isolamento por emissora | Falta aferir carga real nas emissoras |
| 03 HMO | 14 módulos abertos no Electron, acesso após reinício dos processos e gravação persistida | Paridade legada completa e boot offline do Windows ainda sem aceite |
| 04 Web | Entrada de votação e interações em Chromium com respostas controladas | O modo offline-r3 é isolado, sem catálogo de contas do legado |
| 05 Mobile | Regressão de componentes compartilhados | Primeiro acesso e renovação de conta em aparelho pendentes |
| 06 TV e Preview | Painel OTT e voto em Chromium | Pareamento de conta, controle remoto e Fire TV físicos pendentes |
| 07 Smart Player | Regressão de áudio, catálogo e música | Falta ensaio prolongado em rede degradada |
| 08 Interatividade | Enquete, batalha, quiz, convite de uso único, replay de alterações | Votação não autentica a conta integral do ouvinte |
| 09 XML e mídia | Dois XMLs, imagem persistida e arquivo de mídia copiado com o banco | Sem inventário SHA-256 autorizado do acervo original |
| 10 Administração | Inventário de dispositivos e sessões por emissora visto no Electron, permissões e revogação testadas | Faltam funções globais do Super Admin, inclusive financeiro e licenciamento |
| 11 Principal | Backup cifrado do PostgreSQL e mídia, bloqueio de escrita durante congelamento | Não garante continuidade de gravações entre cópias |
| 12 Reserva B | Banco restaurado da cópia de B em ambiente descartável | Falta atualização contínua do banco ativo da reserva |
| 13 Reserva C | Cópia verificada em C, repetição sem transferência e promoção controlada | Falta ensaio de partição em hosts separados |
| 14 Comutação | Assinaturas, geração, digest e recusa de repetição | Nenhuma promoção automática por perda de comunicação |
| 15 Recuperação | A → B → C → A em laboratório com transferências controladas | Retorno automático sem perda ou duplicação não demonstrado |
| 16 Auditoria | Hash dos arquivos locais e teste de importação incremental com divergências e deduplicação | Requer conteúdo original para confirmar correspondência e titularidade |
| 17 Integração | API recompilada, ASAR conferidos, dois instaladores novos, verificação de ZIP e saída segura do BAT | Instalação física, serviços após boot, automação integral do vMix e homologação das emissoras pendentes |

O espelhamento opcional publica pontos completos por hora. O monitor de cada reserva verifica o recibo por minuto e repete a tentativa após falha. A mídia deve estar na pasta configurada do backup. A geração do arquivo de mídia e o dump de banco não compartilham uma transação. Não há garantia de perda zero. O ensaio usou pg_dump real em banco descartável e verificou envio sem bytes adicionais na segunda passagem. O resultado não mede consumo em produção.

A ferramenta de acervo exige um inventário confiável da origem e compara bytes por SHA-256. Mantém os IDs no inventário e cria recibos separados para objetos com conteúdo compartilhado. O destino requer armazenamento protegido. O levantamento de public e src/assets encontrou 308 arquivos, 214 hashes distintos e 49 grupos de conteúdo repetido. As 75 entradas sem correspondência por tamanho e ETag permanecem inconclusivas. Nenhuma exclusão ou atribuição automática de proprietário foi realizada.

Seguir [o procedimento físico da R3](HOUSEMIX_PILOTO_FISICO.md).

## 17/12/2026 — Offline First 1.0.3 R4 e Nexo Backup

O [contrato de integração](../NEXO_BACKUP_INTEGRACAO.md) descreve a configuração do serviço e as respostas reais do Gateway. Em clientes gerenciados pela R4 usar esse procedimento no lugar do espelhamento de pastas da R3. Manter os backups horários históricos. A aplicação Nexo Backup tem interface própria e não foi recriada neste projeto.

| Grupo | Exercitado nesta revisão | Pendência para aceite |
|---|---|---|
| 01 Gateway | HTTPS em loopback, token administrativo, desafio Ed25519, verificação do escopo e da revisão, recusa de repetição | Instalar certificados definitivos e conectar o aplicativo Nexo Backup |
| 02 Realtime | Retomada de eventos, reconexão e segregação de clientes | Medir latência sob carga e durante partições |
| 03 HMO | Electron com saída bloqueada, login novo após reinício de processos, 14 módulos acessados e dados persistidos | Paridade de todo o legado, inicialização a frio do Windows e aceite operacional |
| 04 Web | Build isolado e cenários de navegador com respostas de Gateway controladas | Login de conta integral independente e piloto da emissora |
| 05 Mobile | Regressão das funções compartilhadas de associação e Player | Pareamento integral e reconexão no aparelho |
| 06 TV e Preview | Painel OTT em Chromium, voto, enquete, batalha e quiz | Primeira autenticação e controle em Fire TV |
| 07 Smart Player | Histórico, catálogo, bloqueios e eventos de música | Teste prolongado com tráfego, ADS, buffer e mídia da emissora |
| 08 Interatividade | Votação local e reconciliação em réplica | Pareamento convidado não concede acesso à conta integral |
| 09 XML e mídia | Duas saídas de estúdio, imagem persistida, blocos cifrados, mudanças de XML e recusa de conteúdo alterado | Validação dos bytes do acervo autorizado e coerência mídia/banco durante escritas |
| 10 Administração | Dispositivos, sessões, revogação, gestão de B/C por cliente e estado preservado entre reinícios | Funções completas do Super Admin, incluindo financeiro e licenças |
| 11 A | Tentativa de desabilitação negada, leitura transacional de banco isolado, captura local sem depender do receptor | Ensaiar custo de varredura e retenção em escala real |
| 12 B | Configuração de volume e pasta, pausa, coleta de dois pontos atrasados, recuperação de banco do backup histórico e recusa de desligamento em serviço | Materialização contínua do fluxo incremental em PostgreSQL pronto para uso e teste no computador central |
| 13 C | Configuração HTTPS e referência de cofre, desligado por padrão | Adaptador e infraestrutura online futura. A simulação A/B/C da suíte de autoridade não valida o transporte futuro |
| 14 Comutação | Rejeição de provas inválidas, geração antiga e reserva desligada. Transferência assinada e autorização de retorno por arquivo | Isolamento comprovado do nó falho e automação da ativação física sem dois escritores |
| 15 Recuperação | Pausa sem perda do histórico de pontos, reinício do Gateway e rejeição de retrocesso de cursor | Recuperação de todos os commits, reconciliação final e ensaio de desastre sem perda |
| 16 Auditoria | SHA-256, autenticação de arquivos e recibos, retomada após orçamento insuficiente e falha ao adulterar conteúdo | Inventário de produção confiável, vínculo dos proprietários, medição física de rede e disco |
| 17 Integração | Lotes do vMix com recibos e autoridade, API PostgreSQL, pacote do Gateway testado, instaladores de homologação recompilados | Instalação em Windows, ciclo de atualização com vMix real, disparos restantes e aceite da emissora |

O processo local captura os registros das tabelas públicas por ponto consistente e lê as mídias em separado. O teste confirmou transferência do banco de ensaio e dos arquivos, sem depender do backup horário para detectar novos pontos. Os testes não demonstram a reprodução de cada transação intermediária. Os contadores do processo não medem o tráfego total da rede. A produção deve permanecer inalterada.

## 18/12/2026 — candidato local 1.0.105

Resultados em laboratório sem acesso à produção. As provas de integração usam estações e chaves descartáveis. Resultados de componentes não substituem o aceite do grupo inteiro.

| Grupo | Evidência nesta rodada | Pendência |
|---|---|---|
| 01 Gateway | TLS, publicação antiga recusada e autoridade após reinício | Infraestrutura pública e contas reais |
| 02 Realtime | Replay de música via WebSocket e concorrência de versões | Demais módulos e latência na emissora |
| 03 HMO | Controle de origem e permissões da ponte | Paridade e operação completa local |
| 04 Web | Pareamento de convidado e votos em Chromium isolado | Sessão completa de conta e catálogo |
| 05 Mobile | Testes de componentes compartilhados | Conta, QR, reprodução e reconexão em aparelho |
| 06 TV | Painel OTT com respostas controladas | Aplicativo completo, Preview, Fire TV e pareamento |
| 07 Inteligentes | Suíte Vitest, incluindo cache e sincronização | Carga real, anúncios e reprodução prolongada |
| 08 Interatividade | Gravação transacional, enquete, batalha e quiz | Chat e demais participações com público |
| 09 XML e mídias | Virada no segundo, PNG, campos de geral, arquivos duplos, proteção contra edição antiga e integridade de acervo | Demais XMLs e acervo integral sem os limites do importador |
| 10 Super Admin | Gateway protegido, revogação, autenticação e isolamento de estações | Paridade do painel e auditoria completa |
| 11 A | Recusa de grade vazia, comparação da origem com os registros, credenciais e recuperação | Cobertura de todos os domínios e partida a frio |
| 12 B | Pipe Windows com entrega única, TLS, proteção durante atendimento e replay | Serviço central e pareamento final de máquinas |
| 13 C | Apenas em ambiente de teste, sem alteração em produção | Manter desativado por decisão do cliente |
| 14 Comutação | Congelamento transacional e A/B/C/A assinado com rejeição de replay | Decisão automática sob partição e isolamento comprovado do antigo principal |
| 15 Recuperação | Restauração de PostgreSQL e mídia, repetição sem bytes adicionais | Conciliação contínua sob escrita em todos os domínios |
| 16 Auditoria | Isolamento de API, conferência de hashes e falhas transitórias no Windows | Tráfego e custos em janelas comparáveis reais |
| 17 Homologação | Ensaios de integração, tipos e build | Aceite físico e comprovação de independência total |

Não liberar o canal oficial com grupos críticos abertos.
