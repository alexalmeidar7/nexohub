# Matriz de requisitos do Bloco 1

Base ec0188b5f, branch feature/housemix-offline-operacional, PR #383.

Cada requisito fica aberto até receber evidência direta da implementação e da validação. A evidência de grupo registra a cobertura parcial. Uma exigência física pode ser registrada em separado depois da validação automatizada equivalente.

Antes de encerrar, conferir cada requisito aberto. Retomar a execução para cada pendência de programação e registrar o resultado com o caminho do código e o teste executado.

| Grupo | Dependências | Status | Evidência parcial registrada |
| --- | --- | --- | --- |
| 1. Provisionamento | 02, 06, 16 | Aberto | Runtime PostgreSQL 17.12 e reinicialização em instância descartável |
| 2. Identidade e autoridade | 01, 06, 12 | Aberto | Pareamento com certificado fixado e convite descartável |
| 3. Importação | 02, 08 | Aberto | Música, Programas e Apresentadores no PostgreSQL descartável |
| 4. Storage | 03, 08 | Aberto | Cache de imagens públicas e privadas referenciadas por Programas e Apresentadores |
| 5. Ativação operacional | 01 a 04, 08, 12 | Aberto | Área local de Música e Programas no HMD |
| 6. LAN | 02, 12 | Aberto | TLS, descoberta assinada e revogação em testes automatizados |
| 7. Realtime | 06, 08 | Aberto | Journal e distribuição para Música, Programas e feeds XML |
| 8. Módulos operacionais | 03 a 07, 12 | Aberto | Música, Programas, Roteiros, Citações e Promoções: integração candidata parcial; validação PostgreSQL/Windows pendente |
| 9. Música no Ar | 02 a 07 | Aberto | Importação incremental, histórico e catálogo local |
| 10. Programas, Roteiro e vMix | 03, 04, 07, 08 | Aberto | Programas, Apresentadores e feeds XML locais |
| 11. Locutor e Cenários | 04, 06 a 08, 10 | Aberto | Réplica de feeds XML |
| 12. Autenticação e licença | 02, 06 | Aberto | Sessões locais e autorização por dispositivo |
| 13. Recuperação | 01 a 08, 12, 15 | Aberto | Reconexão e retomada de importações de Música e Programas |
| 14. Indicadores | 01, 03 a 08, 15 | Aberto | Status parcial guiado pela fonte e distribuição |
| 15. Backup | 01, 02 | Aberto | Dump e pacote operacional autenticados, teste de retomada do complemento |
| 16. Instalador | 01, 02, 05, 06, 12, 15 | Aberto | Recursos declarados no instalador normal, binários validados separadamente |

## TAREFA 01 — Instalação e provisionamento automático

- [ ] 01.1 Integre ao instalador normal do House Mix Desktop:
- [ ] 01.2 PostgreSQL local.
- [ ] 01.3 House Mix Server.
- [ ] 01.4 API local autenticada.
- [ ] 01.5 Migrations versionadas.
- [ ] 01.6 Configuração de serviços.
- [ ] 01.7 Diretórios de banco, mídias e backups.
- [ ] 01.8 Credenciais protegidas.
- [ ] 01.9 Inicialização automática.
- [ ] 01.10 Recuperação após falhas e reinicialização do Windows.
- [ ] 01.11 Atualização de instalações existentes sem perda de dados.
- [ ] 01.12 O usuário não deverá precisar configurar manualmente variáveis de ambiente, executar scripts técnicos ou instalar componentes separadamente para utilizar a operação local normal.
- [ ] 01.13 Preserve os mecanismos de segurança e homologação existentes, integrando-os ao processo automatizado de provisionamento.

## TAREFA 02 — Identificação do principal e secundários

- [ ] 02.1 Reaproveite a identificação existente P, S1, S2 e demais dispositivos.
- [ ] 02.2 Implemente:
- [ ] 02.3 Identificação automática do papel do dispositivo.
- [ ] 02.4 Provisionamento do servidor no computador principal.
- [ ] 02.5 Descoberta ou configuração segura do endereço do principal pelos secundários.
- [ ] 02.6 Cadastro e autorização dos dispositivos.
- [ ] 02.7 Identidade persistente após reinicialização.
- [ ] 02.8 Isolamento por emissora.
- [ ] 02.9 Proteção contra dois computadores assumirem simultaneamente a autoridade de gravação.

## TAREFA 03 — Importação inicial do banco

- [ ] 03.1 Implemente a importação inicial dos dados operacionais reais de cada emissora para o PostgreSQL local.
- [ ] 03.2 Preserve:
- [ ] 03.3 IDs originais.
- [ ] 03.4 Relacionamentos.
- [ ] 03.5 Históricos.
- [ ] 03.6 Configurações.
- [ ] 03.7 Permissões.
- [ ] 03.8 Cadastros.
- [ ] 03.9 Dados operacionais.
- [ ] 03.10 Implemente paginação, checkpoints, progresso real, validação de integridade, retomada após interrupção e prevenção de duplicidades.
- [ ] 03.11 A importação deve ser incremental nas execuções seguintes.
- [ ] 03.12 Não importe indiscriminadamente dados de outras emissoras.
- [ ] 03.13 Não declare a importação concluída sem verificar a integridade dos registros e relacionamentos.

## TAREFA 04 — Migração de arquivos e Storage

- [ ] 04.1 Implemente a distribuição local dos arquivos necessários à operação:
- [ ] 04.2 Imagens.
- [ ] 04.3 Logos.
- [ ] 04.4 Selos.
- [ ] 04.5 Fotos.
- [ ] 04.6 Mídias.
- [ ] 04.7 Documentos.
- [ ] 04.8 Arquivos de programas.
- [ ] 04.9 Roteiros.
- [ ] 04.10 Cenários.
- [ ] 04.11 Outros assets necessários ao funcionamento dos módulos.
- [ ] 04.12 Utilize cache persistente, identificação por hash, deduplicação, verificação de integridade, atualização incremental e reaproveitamento dos arquivos já existentes.
- [ ] 04.13 Implemente controle de orçamento e volume de transferências.
- [x] 04.14 Não execute download indiscriminado de todo o Storage de produção. Desenvolva e valide o mecanismo de transferência controlada, respeitando os limites de custo autorizados. Evid?ncia em infra/offline-first/api/tests. station-storage.test.mjs validou sele??o por refer?ncia, teto de chamadas e interrup??o por limite do servi?o.

## TAREFA 05 — Ativação operacional Offline First

- [ ] 05.1 Integre o banco local ao House Mix Desktop real.
- [ ] 05.2 Não mantenha a operação restrita a páginas de homologação.
- [ ] 05.3 Após o provisionamento, importação e validação, o principal deverá utilizar o PostgreSQL local como fonte prioritária.
- [ ] 05.4 O Desktop deverá iniciar e operar sem depender de uma sessão ativa do Supabase, respeitando as regras de autenticação e licenciamento.
- [ ] 05.5 Não simule sessões Supabase ou ignore permissões para obter funcionamento offline.
- [ ] 05.6 Não declare funcionamento integral enquanto existirem módulos operacionais dependentes exclusivamente da nuvem.

## TAREFA 06 — Comunicação LAN

- [ ] 06.1 Implemente a comunicação segura entre principal e secundários.
- [ ] 06.2 Inclua:
- [x] 06.3 Descoberta do servidor. Testes Node do desafio e descoberta autenticada em desktop/lan-discovery.cjs.
- [ ] 06.4 Identificação do IP e nome do computador.
- [x] 06.5 HTTPS/TLS. Teste de transporte em infra/offline-first/api/tests/program-lan.test.mjs.
- [x] 06.6 Validação de certificado. Testes de pin e rejeição do certificado incorreto no transporte Desktop.
- [ ] 06.7 Configuração restrita do firewall.
- [x] 06.8 Autenticação por dispositivo. program-lan.test.mjs e local-operator-api.test.mjs verificam credencial por dispositivo.
- [x] 06.9 Revogação de acesso. Testes de integração do listener e revogação do dispositivo.
- [ ] 06.10 Reconexão automática.
- [ ] 06.11 Isolamento entre emissoras.
- [ ] 06.12 Proteção contra conexões não autorizadas.
- [ ] 06.13 Durante a operação normal, os secundários deverão consultar o principal, sem repetir diretamente as mesmas consultas ao Supabase.

## TAREFA 07 — Realtime local

- [ ] 07.1 Implemente distribuição imediata de alterações pelo servidor da rádio.
- [ ] 07.2 Utilize os mecanismos existentes de journal, WebSocket, eventos, snapshots e filas persistentes.
- [ ] 07.3 Inclua:
- [ ] 07.4 Eventos emitidos após confirmação da gravação.
- [ ] 07.5 Confirmação de recebimento.
- [ ] 07.6 Checkpoints.
- [ ] 07.7 Identificação de eventos perdidos.
- [ ] 07.8 Replay.
- [ ] 07.9 Reconciliação.
- [ ] 07.10 Idempotência.
- [ ] 07.11 Recuperação após reinicialização.
- [ ] 07.12 Reconexão com backoff.
- [ ] 07.13 Tratamento de conflitos por domínio.
- [ ] 07.14 Priorize eventos em vez de polling excessivo.

## TAREFA 08 — Migração integral dos módulos operacionais

- [ ] 08.1 Faça uma auditoria das rotas, componentes, hooks, consultas, mutations, RPCs e demais dependências efetivamente utilizadas pelo HMD.
- [ ] 08.2 Implemente leitura, criação, edição, inativação lógica e demais operações necessárias pelo backend local.
- [ ] 08.3 Cubra todos os módulos operacionais presentes no House Mix Desktop, incluindo as dependências compartilhadas com o House Mix Online.
- [ ] 08.4 Considere:
- [ ] 08.5 Agenda.
- [ ] 08.6 Programas.
- [ ] 08.7 Participantes.
- [ ] 08.8 Citações. Candidato local: schema 013, importação, CRUD versionado e interface existente; integração e consumidores pendentes.
- [ ] 08.9 Promoções. Candidato local: schema 013, imagens por hash, importação e CRUD na interface; integração e consumidores pendentes.
- [ ] 08.10 Logos e patrocinadores.
- [ ] 08.11 Enquetes.
- [ ] 08.12 Batalhas.
- [ ] 08.13 Quiz.
- [ ] 08.14 Roteiro.
- [ ] 08.15 Música no Ar.
- [ ] 08.16 Cenários.
- [ ] 08.17 Ticker.
- [ ] 08.18 Ao Vivo.
- [ ] 08.19 Relatórios.
- [ ] 08.20 vMix Control.
- [ ] 08.21 ADS.
- [ ] 08.22 Configurações.
- [ ] 08.23 Ferramentas.
- [ ] 08.24 Módulo Locutor.
- [ ] 08.25 Demais módulos e dependências encontrados no inventário real do HMD.
- [ ] 08.26 Serviços que possuem natureza obrigatoriamente externa, como redes sociais e streaming remoto, devem possuir tratamento explícito de indisponibilidade, cache e filas quando aplicável. Não simule funcionamento offline de serviços que necessitam de internet.
- [ ] 08.27 Preserve as interfaces existentes e as regras de negócio.

## TAREFA 09 — Música no Ar e Curiosidades

- [ ] 09.1 Conclua a integração operacional de:
- [ ] 09.2 Leitura automática do arquivo da automação.
- [ ] 09.3 Leitura independente de página aberta.
- [ ] 09.4 Música atual.
- [ ] 09.5 Artista.
- [ ] 09.6 Horário de início.
- [ ] 09.7 Duração real.
- [ ] 09.8 Histórico persistente.
- [ ] 09.9 Últimas 50 músicas.
- [ ] 09.10 Catálogo de curiosidades.
- [ ] 09.11 Importação Excel.
- [ ] 09.12 Músicas sem curiosidade.
- [ ] 09.13 Palavras bloqueadas.
- [ ] 09.14 Envio manual e automático.
- [ ] 09.15 Distribuição imediata pelo servidor local.
- [ ] 09.16 Persistência após reinicialização.
- [ ] 09.17 Prevenção de registros duplicados.
- [ ] 09.18 Preserve o histórico completo, mesmo que a interface exiba somente as últimas 50 músicas.
- [ ] 09.19 Garanta que a lista de músicas sem curiosidade utilize a totalidade dos registros elegíveis, sem limites indevidos.
- [ ] 09.20 O computador principal deverá ser responsável pela captura e gravação da automação. Os secundários deverão receber os dados do principal.
- [ ] 09.21 Integre as funcionalidades à interface normal de Música no Ar.

## TAREFA 10 — Programas, Roteiro e vMix

- [ ] 10.1 Conclua a integração local de:
- [ ] 10.2 Grade de programação.
- [ ] 10.3 Programas e apresentadores.
- [ ] 10.4 Participantes.
- [ ] 10.5 Selos e logos.
- [ ] 10.6 Roteiros.
- [ ] 10.7 Imagens de roteiro.
- [ ] 10.8 Presets.
- [ ] 10.9 Automações.
- [ ] 10.10 Comandos vMix.
- [ ] 10.11 Histórico de comandos.
- [ ] 10.12 Relatórios.
- [ ] 10.13 Mensagens A Seguir e Daqui a Pouco.
- [ ] 10.14 Publicação de XMLs.
- [ ] 10.15 Preserve os nomes dos arquivos, caminhos, contratos XML, XPath e formatos utilizados pelo vMix.
- [ ] 10.16 Todos os feeds necessários à operação devem ser produzidos localmente sempre que seus dados estiverem disponíveis no servidor da emissora.
- [ ] 10.17 Preserve o rodízio local de logos e patrocinadores.
- [ ] 10.18 Evite downloads e geração repetitiva de PNGs.

## TAREFA 11 — Módulo Locutor e Cenários

- [ ] 11.1 Integre ao servidor local:
- [ ] 11.2 Módulo Locutor.
- [ ] 11.3 Cenários horizontais.
- [ ] 11.4 Cenários verticais.
- [ ] 11.5 Cenários de estúdio.
- [ ] 11.6 Cenários interativos.
- [ ] 11.7 Roteiros.
- [ ] 11.8 Música no Ar.
- [ ] 11.9 Enquetes.
- [ ] 11.10 Batalhas.
- [ ] 11.11 Quiz.
- [ ] 11.12 Chat.
- [ ] 11.13 Programação.
- [ ] 11.14 Informações ao vivo.
- [ ] 11.15 Cache da previsão do tempo.
- [ ] 11.16 Preserve os recursos que dependem de serviços externos, mas impeça que uma falha externa derrube a operação interna.
- [ ] 11.17 Valide o funcionamento dos consumidores locais com o House Mix Online fechado.

## TAREFA 12 — Autenticação e licenciamento

- [ ] 12.1 Implemente:
- [ ] 12.2 Login local.
- [ ] 12.3 Permissões por usuário.
- [ ] 12.4 Permissões por emissora.
- [ ] 12.5 Permissões por módulo.
- [ ] 12.6 Identidade do dispositivo.
- [ ] 12.7 Sessões seguras.
- [ ] 12.8 Renovação de sessões.
- [x] 12.9 Revogação. local-operator-api.test.mjs passou com sessão nativa, revogação e recusa do login após inativação. Entrada operacional em src/components/LocalOperatorManagement.tsx.
- [ ] 12.10 Credenciais criptografadas.
- [ ] 12.11 Sincronização controlada dos operadores.
- [ ] 12.12 Licenciamento local com validação online diária à 00:00.
- [ ] 12.13 Uma indisponibilidade momentânea da internet não deverá interromper indevidamente uma operação previamente autorizada.
- [ ] 12.14 Preserve as políticas de segurança, validade de licenciamento e isolamento.
- [ ] 12.15 Nunca exponha service_role, senhas administrativas ou tokens privilegiados ao renderer.

## TAREFA 13 — Operação durante falhas

- [ ] 13.1 Implemente e teste os seguintes cenários:
- [ ] 13.2 Queda da internet.
- [ ] 13.3 Perda da conexão LAN.
- [ ] 13.4 Reinicialização do principal.
- [ ] 13.5 Reinicialização do secundário.
- [ ] 13.6 Falha temporária do PostgreSQL.
- [ ] 13.7 Falha do House Mix Server.
- [ ] 13.8 Interrupção da importação.
- [ ] 13.9 Falta de espaço em disco.
- [ ] 13.10 Perda de confirmação de gravação.
- [ ] 13.11 Eventos duplicados.
- [ ] 13.12 Eventos fora de ordem.
- [ ] 13.13 Reconexão.
- [ ] 13.14 Recuperação de operações pendentes.
- [ ] 13.15 Preserve o último estado válido e as filas persistentes.
- [ ] 13.16 Não permita gravações conflitantes ou dupla autoridade.
- [ ] 13.17 Prepare o contrato para o Modo reserva sem ativar automaticamente o Plano C ou simular que os planos B e C já estão disponíveis.

## TAREFA 14 — Indicadores reais de status

- [ ] 14.1 Substitua o indicador atual baseado apenas em atividade de leitura ou gravação por indicadores que representem a fonte operacional efetivamente utilizada.
- [ ] 14.2 Reaproveite e revise o código já publicado na PR #383.

### Computador principal — P

- [ ] 14.3 Estados previstos:
- [ ] 14.4 Preparando banco local.
- [ ] 14.5 Sincronizando banco · XX%.
- [ ] 14.6 Importando arquivos · XX%.
- [ ] 14.7 Offline · Banco local ativo.
- [ ] 14.8 Sincronizando alterações.
- [ ] 14.9 Banco local indisponível.
- [ ] 14.10 Online · Modo reserva — somente quando uma fonte online autorizada estiver efetivamente ativa.

### Computadores secundários — S1, S2...

- [ ] 14.11 Estados previstos:
- [ ] 14.12 Localizando computador principal.
- [ ] 14.13 LAN · Lendo do principal.
- [ ] 14.14 Reconectando ao principal.
- [ ] 14.15 Sem conexão disponível.
- [ ] 14.16 Online · Modo reserva — somente quando uma fonte online autorizada estiver efetivamente ativa.
- [ ] 14.17 Não confunda leitura de arquivo local com leitura do PostgreSQL local.
- [ ] 14.18 Não confunda conexão do módulo Música com a autoridade de todos os módulos.
- [ ] 14.19 Não exiba status offline integral enquanto módulos operacionais estiverem consultando diretamente o Supabase.
- [ ] 14.20 Não simule porcentagens, conexões ou estados.
- [ ] 14.21 Ao clicar no indicador, apresente um painel contendo informações reais disponíveis:
- [ ] 14.22 Identificação do dispositivo.
- [ ] 14.23 Nome e IP do servidor.
- [ ] 14.24 Fonte operacional dos dados.
- [ ] 14.25 Estado do PostgreSQL.
- [ ] 14.26 Estado do House Mix Server.
- [ ] 14.27 Progresso da importação.
- [ ] 14.28 Quantidade de registros importados.
- [ ] 14.29 Progresso dos arquivos.
- [ ] 14.30 Última sincronização.
- [ ] 14.31 Dispositivos conectados.
- [ ] 14.32 Latência LAN.
- [ ] 14.33 Fila de eventos.
- [x] 14.34 Último backup. A rota autenticada expõe o timestamp da última cópia verificada da emissora e SystemStatusChip o exibe quando disponível.
- [ ] 14.35 Motivo de falha.
- [ ] 14.36 Motivo de eventual utilização do Modo reserva.
- [ ] 14.37 Mantenha a identidade visual azul do House Mix, com layout limpo e discreto. Não utilize verde como cor padrão do indicador.

## TAREFA 15 — Backup local automático

- [ ] 15.1 Implemente e integre:
- [ ] 15.2 Agendamento automático.
- [x] 15.3 Backup PostgreSQL. Evid?ncia em infra/offline-first/api/tests. station-database-backup.test.mjs validou dump em PostgreSQL descart?vel.
- [ ] 15.4 Backup dos arquivos operacionais.
- [x] 15.5 Criptografia. Evid?ncia em infra/offline-first/api/tests. station-file-backup.test.mjs e database-backup.test.mjs validaram AES-GCM.
- [ ] 15.6 Verificação de integridade.
- [x] 15.7 Hash dos arquivos. Evid?ncia em infra/offline-first/api/tests. station-file-backup.test.mjs validou manifesto com SHA-256 por arquivo.
- [x] 15.8 Histórico de backups. Evid?ncia em infra/offline-first/api/tests. backup-cycle.test.mjs validou recibos autenticados por ID no hist?rico.
- [ ] 15.9 Política de retenção.
- [ ] 15.10 Controle do espaço em disco.
- [ ] 15.11 Recuperação após interrupção.
- [ ] 15.12 Restauração em ambiente isolado.
- [ ] 15.13 Preparação para futura replicação ao Servidor Reserva Nexo.
- [ ] 15.14 Reaproveite os mecanismos de backup e restauração já implementados.
- [x] 15.15 Não sobrescreva backups válidos ou elimine dados reais durante os testes. Evid?ncia em infra/offline-first/api/tests. backup-cycle.test.mjs usou arquivos descart?veis e verificou a preserva??o da c?pia anterior.

## TAREFA 16 — Instalador e atualização do Desktop

- [ ] 16.1 Integre todos os componentes desenvolvidos ao instalador normal do House Mix Desktop.
- [ ] 16.2 Garanta compatibilidade com:
- [ ] 16.3 Instalação limpa.
- [ ] 16.4 Atualização da V. 1.0.95.
- [ ] 16.5 Computador principal.
- [ ] 16.6 Computador secundário.
- [ ] 16.7 Banco existente.
- [ ] 16.8 Configurações existentes.
- [ ] 16.9 Arquivos locais existentes.
- [ ] 16.10 Reinicialização do Windows.
- [ ] 16.11 Valide o empacotamento, as dependências, o provisionamento, a preservação dos dados e a inicialização dos serviços.
- [ ] 16.12 Execute as validações técnicas necessárias, incluindo compilação local, sem publicar releases ou gerar builds de distribuição intermediários.
- [ ] 16.13 O build definitivo será realizado somente após a implementação do Bloco 2 na mesma PR.

## Evid?ncias parciais adicionais

- 04.12 e 04.13. O teste station-import.test.mjs passou em PostgreSQL descart?vel com arquivo adiado por or?amento, retomada incremental, manuten??o de edi??o local e reaproveitamento do hash. O escopo permanece restrito ? m?dia referenciada de Programas e Apresentadores.
- 15.11. backup-cycle.test.mjs passou com retomada do complemento e recupera??o concorrente de um lock autenticado cujo PID j? saiu. Locks legados, inv?lidos ou ativos s?o preservados.

## Critérios transversais

| Requisito | Status | Evidência ou pendência |
| --- | --- | --- |
| Plano A como fonte prioritária e autoridade única por emissora | Aberto | Autoridade local testada para Música e Programas. Demais módulos pendentes. |
| Contratos dos planos B e C, com Modo reserva e Plano C desativado por padrão | Aberto | Contrato de autoridade presente. Homologação de cenários do Bloco 1 pendente. |
| Smart Distribution com presença, conexões, assinaturas, prioridades e sincronização | Aberto | smart-distribution.test.mjs registra cobertura parcial. Assinaturas para todos os módulos pendentes. |
| Status Distribuindo dados. Prioridade máxima de Música no Ar. Smart Break interno ao Player TV | Aberto | Verificar status, prioridade e regressão dos consumidores no mesmo ensaio de integração. |
| Bateria final de TypeScript, Vitest, Node, Electron, .NET, migrations, PostgreSQL isolado e integração | Aberto | Executar ao fechar as pendências de programação. |
| Homologação física de LAN e instalação/atualização Windows V. 1.0.95 | Física pendente | Instalação em máquina limpa, atualização com dados existentes, reinicialização e dois dispositivos. |
| PR #383 em rascunho, commit consolidado após conclusão, sem merge ou build de distribuição | Aberto | Branch preservada. Falta concluir os grupos antes de consolidar. |

- 14.24 a 14.35. O painel mostra fonte autenticada de Música, conexões e assinaturas por módulo, tempo de resposta da API pela LAN, leituras em fila e em execução e falhas conhecidas. Os testes smart-distribution.test.mjs e music-api.test.mjs verificaram isolamento por emissora das contagens, dos recibos de importação e da resposta do PostgreSQL. A quantidade de itens já importados não determina o percentual de uma importação em execução.
- 12.12. A revisão local encontrou campos da emissora editáveis pelo próprio titular e dados financeiros no armazenamento do navegador. A licença diária precisa de uma fonte de autorização administrada separadamente. Os campos existentes não foram usados para autorizar acesso.

- 01, 06 e 16. O gancho NSIS normal ganhou regras de firewall do executável Node embarcado, limitadas ao perfil Privado, sub-rede local, porta HTTPS e descoberta multicast. Host exige regras válidas e interface privada inequívoca. A identidade persistente usa DPAPI e o certificado público pode ser exportado. Foram executados 31 testes .NET, 14 Node de TLS/LAN e o pré-processamento NSIS. As regras não foram aplicadas no firewall real desta máquina.
- 02 e 06. A recuperação de pareamento usa confirmação nativa e conserva o perfil ativo até o novo recibo autenticado da mesma emissora. Os testes Node cobriram falha transitória, recusa de outra emissora e reenvio. A troca em dois computadores e o instalador permanecem sem homologação física.
- 07, 08 e 10. Roteiros integra o workspace local com histórico de revisões, inativação, controle de versão, importação incremental e stream autenticado com replay e ACK. local-operator-api.test.mjs e station-import.test.mjs passaram no PostgreSQL 17 descartável. A integração completa de consumidores e de todos os módulos permanece aberta.
- 12.9. Revogação de operadores em Programas, no principal. local-operator-api.test.mjs aprovou sessão nativa, listagem paginada isolada, revogação idempotente e teste de login subsequente. TypeScript passou. Sincronização externa, escopos por módulo e licenciamento diário seguem abertos.
- 04.9 e 10.7. A importação incremental de Roteiros compartilha os limites com Programas. Após orçamento esgotado, nova rodada acrescenta links de mídia ao recibo preservado. station-import.test.mjs verificou reaproveitamento sem nova requisição num cluster descartável.
