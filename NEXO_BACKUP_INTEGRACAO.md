# Nexo Backup e House Mix Offline First 1.0.3 R5

Contrato HTTP v1 para a equipe do aplicativo Windows. A interface gráfica é externa. O processo central é o próprio Gateway de autoridade do House Mix. Não iniciar dois Gateways para o mesmo estado. A implantação da R5 é de homologação.

## Complementos da R5

A versão HTTP permanece v1. O cliente deve ler campos adicionais sem presumir a ordem das propriedades. IDs e e-mails do exemplo são fictícios. Não registrar endereços de e-mail, credenciais, tokens ou assinaturas em logs. O serviço é o mesmo Gateway de autoridade. A e B não dependem de uma identidade Supabase.

### Descoberta por e-mail autorizado

Na API da emissora configurar HOUSEMIX_AUTHORITY_PLAN com A, B ou C, NEXO_BACKUP_SLUG com o slug autorizado, NEXO_BACKUP_STREAM_KEY_FILE com a chave simétrica exclusiva da emissora, NEXO_BACKUP_SIGNING_KEY_FILE com a chave privada Ed25519 do plano e NEXO_BACKUP_EVIDENCE_DIR com diretório local já criado. Entregar ao Gateway acesso somente de leitura aos arquivos de evidência por canal seguro. A assinatura protegida usa a chave pública já vinculada ao plano. Não enviar as chaves privadas ao Gateway.

A consulta usa o e-mail de uma conta local ativa com papel owner. O identificador de origem vem de housemix_station_imports e o tenant de tenants. Exige uma única emissora ativa com autoridade inicializada no banco local. Uma conta apenas na nuvem ou uma conta admin não comprova titularidade. O plano A publica uma etiqueta HMAC-SHA-256 por e-mail normalizado com trim e minúsculas. Não há e-mail em claro nos arquivos de evidência. A cada dez segundos a API publica atomicamente A.json, B.json ou C.json conforme o plano. As permissões das pastas devem impedir que uma emissora substitua arquivos de outra.

Para cadastrar sem digitar slug, tenantId nem ownerId no computador central, fornecer um arquivo de identidade assinado pelo A e chaves públicas conferidas previamente. O exemplo substitui uma entrada do arquivo de estações.

```json
{
  "keys":{"A":"D:/Chaves/A.pub","B":"D:/Chaves/B.pub","C":"D:/Chaves/C.pub"},
  "nexo":{
    "identityFile":"D:/Identidades/radio-lab/A.json",
    "evidence":{"A":"//radio-lab/provas/A.json","B":"E:/ReservaLocal/provas/B.json"},
    "keyFile":"D:/Chaves/radio-lab.stream",
    "source":"//radio-lab/nexo-cifrado",
    "storage":{"principal":"E:/Reservas"}
  }
}
```

identityFile é uma cópia local protegida de A.json. O Gateway valida sua assinatura durante a inicialização. Pode usar uma cópia histórica para identificar a emissora, mas a pesquisa por e-mail exige evidência atual em evidence.A. IDs explícitos que divirjam bloqueiam a inicialização. A descoberta não cadastra emissoras desconhecidas da rede e não dispensa a conferência inicial das chaves. Para evitar exposição, somente o administrador central autenticado pode pesquisar.

```http
POST /v1/admin/nexo-backup/discover HTTP/1.1
Authorization: Bearer <token-do-cofre>
Content-Type: application/json

{"email":"titular@example.invalid"}
```

Exemplo de resposta 200 abreviada. O array inclui todas as emissoras autorizadas correspondentes. Se houver mais de uma, apresentar a seleção ao operador. Nunca escolher a primeira automaticamente.

```json
{"stations":[{"slug":"radio-lab","tenantId":"11111111-1111-4111-8111-111111111111","writer":"A","epoch":"1","serving":{"state":"unknown","plan":null},"revision":0}]}
```

Sem token o servidor responde 401. E-mail inválido retorna 400 invalid_email. O erro 404 station_not_verified abrange ausência de correspondência ou falta de prova válida. O método GET não é aceito nesta rota. Não transmitir o e-mail pela URL.

### Atendimento observado

GET /v1/admin/nexo-backup e a descoberta retornam writer e epoch para a autoridade concedida. O campo serving é independente e demonstra a última resposta operacional observada, sem inferir atendimento pela presença de arquivos, pelo processo iniciado ou pela concessão de autoridade.

```json
{"writer":"B","epoch":"2","serving":{"state":"observed","plan":"B","servedAt":1797500000000}}
```

A API de cada servidor registra a conclusão HTTP 2xx de uma operação autenticada de um dispositivo de trabalho ou principal com sessão de operador verificada em Programas, Música, Comercial, Roteiros ou Interatividade. Não contam o endpoint de saúde, o login isolado ou as rotas backup-*. O relatório não comprova que todo Player está conectado, que o áudio chegou ao ouvinte ou que todos os terminais estão usando o mesmo nó.

O Gateway lê as evidências a cada cinco segundos, valida assinatura, plano, emissora, proprietário e geração. Os relógios precisam estar sincronizados. São aceitos até dois segundos de avanço. O relatório expira em 35 segundos e o atendimento em 30 segundos. servedAt usa milissegundos Unix.

| Estado | Interpretação no aplicativo |
|---|---|
| observed | Uma única prova recente condiz com a autoridade e geração |
| unknown | Sem operação válida recente. Mostrar atendimento desconhecido e manter a autoridade visível |
| conflict | Evidência incompatível ou simultânea. Mostrar alerta e o array observed. Não comutar automaticamente com base no alerta |

Somente planos configurados em evidence podem ser observados. Um período ocioso pode produzir unknown com o servidor saudável. A ausência de prova não autoriza a promoção de uma reserva.

### Telemetria de transferência

O objeto B.progress aparece a partir do primeiro ciclo com ponto pendente. Trata-se dos arquivos e objetos cifrados transferidos entre a origem e a reserva. A criação do snapshot no plano A e o pg_dump horário não entram nessa medição. Exemplo durante uma transferência

```json
{"point":4,"sourceCursor":6,"kind":"incremental","phase":"copy","totalBytes":10485760,"transferredBytes":5242880,"percent":50,"bytesPerSecond":2621440,"pendingFiles":2,"pendingObjects":5}
```

- kind é initial no primeiro ponto e incremental nos seguintes. point identifica o ponto processado, sourceCursor o mais recente disponível no início da leitura. Um ponto concluído não significa que a fila inteira terminou.
- phase progride por inventory, copy, commit e complete. Durante a descoberta de conteúdo os totais ainda indefinidos são null. Não apresentar valores inventados.
- totalBytes é o tamanho cifrado do manifesto transferido e dos objetos ausentes nesta passagem. transferredBytes avança somente por objetos realmente copiados, sincronizados e validados. Um objeto reutilizado não aumenta esses valores. Cada nova passagem por limite de orçamento mede o saldo restante.
- percent fica abaixo de 100 até a publicação do recibo local e do cursor. bytesPerSecond é a média de bytes confirmados por segundo desde o início da passagem, incluindo o inventário. Não representa a capacidade do link.
- pendingFiles conta os arquivos de mídia que ainda dependem de pelo menos um bloco ausente. pendingObjects inclui registros e blocos distintos. Um bloco compartilhado é transferido uma vez. O último resultado permanece disponível quando running é false. Conferir error, lastSuccess e ambos os cursores antes de indicar reserva atualizada.

### Serviço Windows

O pacote traz NexoBackupService.exe, Install-NexoBackup.ps1, node.exe e nexo-backup.mjs. Instalar apenas no computador central com Windows x64 e .NET Framework 4.8. A primeira preparação da autoridade continua separada da instalação. Não iniciar a partir de histórico ausente. Usar N apenas para o processo assistido de preparação. Encerrá-lo de modo controlado antes de instalar o serviço.

Preparar localmente um JSON protegido com as oito propriedades textuais abaixo. Usar os caminhos definitivos e inserir o token a partir do cofre. O exemplo é um modelo e não contém credenciais válidas. O instalador copia a configuração para service.json no diretório instalado, com proteção por ACL. O token é lido como texto pelo serviço. Não incluir o JSON real no ZIP nem em diretório compartilhado ou sincronizado.

```json
{
  "HOUSEMIX_AUTHORITY_GATEWAY_APPROVED":"true",
  "HOUSEMIX_AUTHORITY_PORT":"8080",
  "HOUSEMIX_AUTHORITY_STATE_DIR":"D:/Nexo/Estado",
  "HOUSEMIX_AUTHORITY_STATIONS_FILE":"D:/Nexo/estacoes.json",
  "HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE":"D:/Nexo/Chaves/autoridade.pem",
  "HOUSEMIX_AUTHORITY_ADMIN_TOKEN":"<substituir-pelo-token-do-cofre>",
  "NEXO_BACKUP_CERT":"D:/Nexo/Chaves/localhost.crt",
  "NEXO_BACKUP_KEY":"D:/Nexo/Chaves/localhost.key"
}
```

Verificar o SHA-256 externo. Em sessão administrativa, executar Instalar-Homologacao.bat e escolher I. Informar o caminho absoluto do JSON. Alternativamente, o aplicativo elevado pode invocar a instalação com

```powershell
.\Install-NexoBackup.ps1 -Configuration 'D:\Nexo\service.local.json'
Get-Service -Name HouseMixNexoBackup
```

O instalador confere os arquivos do manifesto e o histórico local, recusa instalação preexistente, configura permissões no diretório de instalação e registra HouseMixNexoBackup com início automático no SCM. Inicia o processo imediatamente e aguarda a sinalização de prontidão do Gateway. O serviço funciona sem janela do aplicativo aberta. O encerramento encaminha STOP pelo canal local e aguarda a liberação do estado. Não usar o BAT N junto com o serviço.

A conta padrão LocalService precisa ler certificados, chaves, configuração e evidências, e escrever nas pastas de estado e destino. Unidades mapeadas na sessão do usuário não estão disponíveis automaticamente. Para SMB autenticado configurar uma identidade de serviço autorizada na rede e ajustar as ACLs antes da operação. Não habilitar acesso anônimo. Se a máquina perder energia e sobrar authority.lock, o serviço pode recusar a partida. Comprovar que não há outro escritor antes da recuperação manual. O início automático pelo SCM não substitui o ensaio de reinício offline do Windows.


## Responsabilidade dos planos

| Plano | Comportamento |
|---|---|
| A | Banco local da emissora. Sempre habilitado e sem comando de desligamento. Continua operando quando o serviço central ou a rede estiverem indisponíveis. Habilitado não significa autorizado a escrever enquanto outra máquina detém a autoridade. |
| B | Reserva no computador do Nexo Backup. Configuração, fila e diretório separados por emissora. Começa desabilitado. O processo central coleta os dados sem depender da janela do aplicativo. |
| C | Configuração futura HTTPS por emissora. Começa desabilitado. Nenhum provedor predefinido. A R5 guarda a preferência, endereço, referência à credencial e timeout. Não conecta, replica ou promove C enquanto o adaptador futuro não estiver instalado. |

O contrato aplica-se aos clientes que têm o objeto `nexo` configurado. O Gateway anterior continua compatível com as estações sem esse objeto. Para uma emissora já em B ou C, não iniciar a migração da política sem reconciliar a autoridade e preparar a política válida. Um estado incompatível bloqueia a inicialização em vez de escolher A por conta própria.

## Instalação e limites de acesso

1. Extrair o ZIP em pasta protegida e verificar o SHA-256 externo. Para o serviço central bastam o Node fornecido e o módulo nexo-backup.mjs, mais o estado, certificados e credenciais locais da instalação. Não é preciso instalar um banco de emissora no computador central para receber os arquivos. O BAT oferece N para execução assistida.
2. Para início automático, usar a opção I do BAT conforme a seção Serviço Windows. Para execução assistida, usar node.exe nexo-backup.mjs. Não manter duas instâncias.
3. Usar uma única instância HTTPS em loopback. No laboratório a porta 8080 é exclusiva. Não executar junto com o preview na mesma máquina e porta. A aplicação valida cadeia e nome do certificado, sem ignorar erros TLS. Nunca encaminhar /v1/admin para os Players nem expor o token a renderizadores. O token administrativo é central e dá acesso a todas as emissoras. Restringir a chamada ao processo de confiança do Nexo Backup.
4. A comunicação com A usa uma pasta de saída local publicada em compartilhamento somente para leitura por B. Exigir SMB 3 com criptografia e autenticação na infraestrutura, sem acesso convidado. Não publicar a raiz do banco, os originais ou a pasta de chaves. O código autentica os dados da réplica, mas não verifica a negociação do SMB. Usar ACLs específicas por emissora e volumes protegidos. Não usar pastas públicas nem sincronização pessoal em nuvem.

### Ambiente do processo central

| Variável | Valor exigido |
|---|---|
| HOUSEMIX_AUTHORITY_GATEWAY_APPROVED | true |
| HOUSEMIX_AUTHORITY_PORT | 8080 no laboratório |
| HOUSEMIX_AUTHORITY_STATE_DIR | Caminho absoluto local persistente para histórico, autoridade e políticas |
| HOUSEMIX_AUTHORITY_STATIONS_FILE | Caminho absoluto do JSON de clientes. Até 100 estações e 256 KiB |
| HOUSEMIX_AUTHORITY_INITIAL_A_APPROVED | true somente para criação inicial aprovada. Remover depois. Nunca inicializar uma instalação cujo histórico tenha desaparecido |
| HOUSEMIX_AUTHORITY_ADMIN_TOKEN | 43 a 128 caracteres base64url aleatórios de alta entropia, fornecidos pelo cofre do aplicativo |
| HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE | Chave privada Ed25519 do administrador do Gateway em PEM, separada das chaves dos planos |
| NEXO_BACKUP_CERT e NEXO_BACKUP_KEY | Caminhos do certificado HTTPS e da chave privada PEM, obrigatórios com nexo. TLS 1.2 ou superior |

Exemplo estrutural do arquivo de clientes, sem material secreto. Os UUIDs são ilustrativos. Obter os reais da configuração local autorizada. Não gerar substitutos para IDs existentes.

```json
[{
  "slug": "radio-lab",
  "tenantId": "11111111-1111-4111-8111-111111111111",
  "ownerId": "22222222-2222-4222-8222-222222222222",
  "keys": {"A":"D:/Chaves/A.pub","B":"D:/Chaves/B.pub","C":"D:/Chaves/C.pub"},
  "nexo": {
    "storage": {"principal":"E:/Reservas","alternativo":"F:/Reservas"},
    "source":"//servidor-lab/nexo-cifrado",
    "keyFile":"D:/Chaves/radio-lab.stream",
    "proofDirectory":"D:/Provas/radio-lab"
  }
}]
```

As três chaves públicas dos planos devem ser Ed25519 diferentes, exclusivas por estação. C precisa de chave pública mesmo desativado pelo modelo histórico de autoridade. Não entregar chaves privadas de A, B ou C ao Gateway. O Nexo Backup pode definir os volumes permitidos no JSON e reiniciar o serviço de forma controlada para carregá-los. As pastas base devem existir. O comando configure seleciona o volume e uma subpasta. O serviço acrescenta o UUID do tenant. Não reutilizar volumes entre organizações sem isolamento por permissões. O armazenamento de política é assinado e associado às chaves dos três planos. Guardar o histórico e as políticas em backup independente.

### Ambiente da API em A

| Variável | Valor |
|---|---|
| NEXO_BACKUP_STREAM_APPROVED | true para iniciar captura recorrente |
| NEXO_BACKUP_TENANT_ID e NEXO_BACKUP_SLUG | Usar o slug cadastrado. A API pode resolver o tenant automaticamente pelo slug quando o ID for omitido. |
| NEXO_BACKUP_OUTBOX | Pasta local absoluta exclusiva, fora da origem de mídia. Sua raiz corresponde ao source de B |
| NEXO_BACKUP_MEDIA | Pasta absoluta que contém a subpasta com o slug da emissora |
| NEXO_BACKUP_STREAM_KEY_FILE | Caminho de arquivo protegido com 32 bytes aleatórios codificados em 64 caracteres hexadecimais. Provisionar a mesma chave por canal seguro em keyFile de B. Uma chave por cliente, distinta da chave histórica |
| HOUSEMIX_BACKUP_CYCLE_APPROVED | Manter true para o backup histórico, com as demais configurações existentes do pg_dump e credencial local |

A captura é independente da leitura de B. Não usar ao mesmo tempo o processo antigo sync-reserves.mjs para a mesma finalidade. Em modo Nexo, o espelhamento legado HOUSEMIX_FULL_MIRROR_APPROVED é substituído pelo canal de dados da R5. O backup histórico do banco permanece horário se configurado e habilitado. A pasta de mídia histórica segue a convenção do Host anterior. Verificar que aponta para os arquivos previstos.

## Contrato de administração

Base de laboratório `https://127.0.0.1:8080`. Exigir certificado válido para o endereço utilizado. Enviar nos endpoints administrativos

```http
Authorization: Bearer <token-injetado-pelo-cofre>
Content-Type: application/json
```

| Método e rota | Finalidade |
|---|---|
| GET /v1/admin/nexo-backup | Lista as emissoras gerenciadas e o estado atual de A, B e C |
| POST /v1/admin/nexo-backup | Um comando por cliente. Limite de 65.536 bytes |
| GET /v1/admin/stations | Autoridade, epoch, grant, histórico recente, cursores de música e programação, eventos e tráfego do Gateway |
| POST /v1/admin/transfer | Transferência planejada existente com provas assinadas |

Exemplo de resposta inicial a GET /v1/admin/nexo-backup

```json
{"version":1,"stations":[{
  "slug":"radio-lab","tenantId":"11111111-1111-4111-8111-111111111111",
  "writer":"A","epoch":"1","revision":0,"A":{"enabled":true},
  "B":{"enabled":false,"paired":false,"cursor":null,"sourceCursor":null,
       "readBytes":0,"writtenBytes":0,"lastSuccess":null,"error":null,"running":false},
  "C":{"enabled":false,"paired":false,"transport":"pending"},
  "storageIds":["principal","alternativo"]
}]}
```

### Pareamento e comandos

Cada linha abaixo é o corpo de um POST separado. Consultar a revisão atual antes de enviar. Não incrementar na interface sem confirmação. Respostas 200 de alteração trazem o objeto atualizado da estação. A revisão é inteira, por emissora, compartilhada entre B e C. O epoch é uma string decimal da autoridade, independente da revisão.

```json
{"slug":"radio-lab","plan":"B","action":"challenge","revision":0}
```

Resposta 200 ilustrativa

```json
{"payload":"<texto-exato-do-desafio>"}
```

O dispositivo assina os bytes UTF-8 exatos de payload com sua chave privada Ed25519 e devolve a assinatura base64url sem padding. O conteúdo é um array JSON com nexo-pair-v1, tenantId, plano, revisão, impressão digital da chave pública, nonce e expiração em milissegundos. Conferir esse escopo antes de assinar. O desafio expira em 120 segundos, é de uso único e fica apenas na memória. Um novo desafio substitui o anterior para o mesmo plano. Não usar essa prova para autenticar ouvintes.

```json
{"slug":"radio-lab","plan":"B","action":"pair","revision":0,"signature":"<assinatura-base64url>"}
{"slug":"radio-lab","plan":"B","action":"configure","revision":1,"storageId":"principal","folder":"RadioLab","budget":134217728}
{"slug":"radio-lab","plan":"B","action":"enable","revision":2}
{"slug":"radio-lab","plan":"B","action":"sync","revision":3}
{"slug":"radio-lab","plan":"B","action":"disable","revision":3}
{"slug":"radio-lab","plan":"B","action":"enable","revision":4}
```

O orçamento é em bytes por ciclo, entre 67.108.897 e 1.099.511.627.776. A subpasta e o identificador de volume aceitam 1 a 64 letras ASCII, números, hífen e sublinhado. A troca de pasta exige desabilitar B primeiro. A pasta anterior permanece intacta. A nova precisa alcançar a origem novamente. A resposta de sync é 202 `{"queued":true}`. Ela não certifica que a sincronização terminou. Consultar GET sem sobrepor requisições. Se uma cópia já estiver em execução, seu término determina o próximo ciclo.

Exemplo de configuração de C, usando a revisão resultante da sequência anterior

```json
{"slug":"radio-lab","plan":"C","action":"configure","revision":5,"endpoint":"https://reserva.example.invalid","credentialRef":"cofre-radio-lab","timeoutMs":10000}
```

C usa o mesmo desafio, pareamento e ações enable e disable. O endereço é uma origem HTTPS sem caminho adicional, senha, consulta ou fragmento. O timeout vai de 1.000 a 60.000 ms. credentialRef é um identificador local no cofre, nunca uma senha. Mesmo habilitado administrativamente, C permanece com transport pending e não é elegível para promoção nesta versão.

## Sincronização e I/O

A API lê as tabelas públicas da instância de uma única emissora em transação PostgreSQL REPEATABLE READ somente leitura. Exige autoridade A não congelada. Cada registro é serializado em JSONB e a mídia é lida em blocos de até 4 MiB. O armazenamento usa o mecanismo AES-256-GCM existente, com identificadores derivados por HMAC e conferência SHA-256. O manifesto cifrado vincula tabelas, registros, caminhos relativos e blocos. Objetos e manifesto têm limite individual de 64 MiB. A publicação do cursor acontece depois dos objetos. Os recibos encadeados são autenticados. Manter o histórico de pontos e os objetos antigos. Não existe limpeza automática.

O ciclo de captura começa após um segundo e aguarda 15 segundos depois da conclusão, com recuo até cinco minutos. Relê o conjunto de dados e arquivos, com custo de disco proporcional ao acervo. Transfere só objetos ausentes no destino. B confere a origem a cada 15 segundos, a cada segundo se atrasado e após 60 segundos em falha. A retomada percorre pontos em ordem. A suspensão não apaga o histórico e A continua acumulando alterações. Dimensionar espaço livre em A e B. A restauração dos arquivos depende do manifesto cifrado e da chave original.

- cursor e sourceCursor medem pontos de captura confirmados por B e observados em A. Não são LSN do PostgreSQL. Após reinício podem aparecer nulos até a primeira leitura. Não comparar com os cursores de música ou de Programas.
- readBytes e writtenBytes são totais de bytes de objetos cifrados copiados em ciclos concluídos desde o início do processo. Não incluem releitura de objetos já presentes, recibos, tráfego SMB/TLS, etapas com falha ou bytes faturados. running indica trabalho em andamento. lastSuccess usa ISO 8601 e pode coexistir com atraso de cursor.
- O GET de estações fornece métricas adicionais em traffic por módulo e conexão. Não somar eventos e requisições como se fossem bytes.
- A sincronização é incremental entre pontos. Não é captura de cada commit via WAL. Alterações transitórias entre duas leituras podem não constar do ponto. A leitura do sistema de arquivos e a do banco não são atomicamente simultâneas. Os arquivos recebidos não constituem, sozinhos, um PostgreSQL em execução.

## Autoridade e proteção de dados

Não promover por ausência de heartbeat. Uma reserva em atendimento recusa desabilitação ou reconfiguração. A troca exige congelamento comprovado na origem, destino reconciliado, digest idêntico e assinaturas verificadas pelo mesmo Gateway. Não aceitar opção de perda de dados no modo gerenciado. Exemplo esquemático de POST /v1/admin/transfer

```json
{"slug":"radio-lab","freeze":{"transfer":{"tenantId":"11111111-1111-4111-8111-111111111111","from":"A","to":"B","epoch":"1","digest":"<sha256>"},"signature":"<assinatura-A>"},"ready":{"transfer":{"tenantId":"11111111-1111-4111-8111-111111111111","from":"A","to":"B","epoch":"1","digest":"<mesmo-sha256>"},"signature":"<assinatura-B>"}}
```

Obter as provas pelas rotinas freezeStation e readyStation existentes. Se proofDirectory estiver configurado, publicar atomicamente o mesmo JSON em `<tenantId>.<epoch>.request.json`. O Gateway verifica a cada 15 segundos e aplica as mesmas regras do endpoint. Para retorno inverter origem e destino com o epoch atual e novas provas. O estado de autoridade informa o grant assinado. Este precisa ser aplicado pelo destino reconciliado via activateStation. Conferir a autoridade local e o serviço antes de liberar tráfego. A autorização automática não restaura o banco nem isola uma máquina inacessível. Se faltar prova, manter o último estado e investigar. O plano exibido pelo Gateway identifica a autorização e não prova que a estação já assumiu.

## Erros e recuperação

Exemplo de conflito

```json
{"error":"reserve_serving"}
```

| HTTP ou estado | Tratamento |
|---|---|
| 400 invalid_request | Rever JSON e tamanho |
| 401 admin_auth_required | Renovar credencial no cofre. Não registrar o token |
| 404 not_enabled ou station_not_found | Conferir cadastro da emissora e bloco nexo |
| 409 immutable_plan ou reserve_serving | Não tentar desativar A ou a reserva em serviço |
| 409 revision_conflict ou invalid_proof | Consultar estado novamente e obter novo desafio se necessário |
| 409 pair_and_configure_first, disable_first ou invalid_configuration | Corrigir a sequência ou os parâmetros |
| 409 reserve_not_eligible ou authority_transfer_rejected | Conferir autoridade, época, destino e assinaturas. Não forçar ativação |
| 409 sync_busy ou 429 station_busy | Aguardar conclusão e consultar a revisão antes de tentar novamente |
| B.error igual a history_conflict, invalid_receipt, source_rollback ou content_conflict | Preservar as duas cópias. Conferir chaves e cadeia, sem resetar cursores |
| B.error igual a source_pending, replication_unavailable, ENOSPC ou budget | Conferir disponibilidade, permissões, espaço e limite. O serviço tenta novamente |
| NEXO_BACKUP_CAPTURE_UNAVAILABLE em A | Conferir tenant, autoridade local, chave, permissões, pasta de mídia e limites dos objetos |

O código administrativo não deve exibir como protegida uma estação apenas porque enabled é true. Conferir a idade da última captura em A, a disponibilidade da origem, os cursores, o estado do serviço, a recuperação em ensaio e o histórico de erros.


## 18/12/2026 — Integração local da candidata 1.0.105

Na estação Windows com perfil confirmado, o HMD abre o perfil protegido e verifica a chave pública A.pub contra a chave Ed25519 da mesma conta. O processo filho recebe o endereço de um pipe do Windows e um segredo efêmero. A prova de abertura é um HMAC SHA-256 sobre o endereço e a resposta é cifrada com AES-256-GCM. O canal atende uma vez e expira em até 60 segundos. As chaves permanentes ficam fora de argumentos, arquivos em texto simples e variáveis de ambiente. O consumidor retira as duas variáveis temporárias de seu ambiente e confere tenant, slug e tipo da chave.

O publicador local grava A.json na pasta nexo-backup do perfil. A validação inclui a identidade do titular da importação. A autoridade em A, por si só, não preenche servedAt. É necessário observar resposta 2xx de uma operação autorizada com sessão do operador. A falta do serviço central não impede a inicialização de A.

No modo gerenciado o diretório de mídia é a subpasta HouseMix-<tenant> da pasta escolhida no assistente. A saída cifrada usa nexo-backup/outbox. O modo externo conserva a convenção de subpasta por slug. A captura continua exigindo NEXO_BACKUP_STREAM_APPROVED=true. Não habilitar apenas por detectar A.pub. A integração entre computadores ainda exige pareamento, rota TLS, material de verificação e validação de recebimento. C continua desabilitado. Não promover reservas por perda de conexão com A.

O teste nexo-host-keys.test.mjs valida recusa da reutilização do canal, assinatura, atendimento efetivo e rejeição de outra conta. Os testes do Gateway e Nexo Backup cobrem TLS, persistência, isolamento e bloqueio de desativação em atendimento. A transmissão entre máquinas físicas e a partida pelo serviço Windows continuam sem homologação.

## 18/12/2026 • Autoridade de acesso e recuperação na base 1.0.105

O adaptador central infra/offline-first/api/scripts/super-admin.mjs recebe um JSON por stdin privado, UTF-8, até 32.768 caracteres. Retorna uma linha JSON. Não registrar entrada, senhas, chaves ou tokens. Não é um endpoint HTTP. O e-mail do titular definido no adaptador identifica a conta. O segredo do cofre autentica o administrador. Somente o computador de administração deve inicializar e conservar a chave privada. A criação inicial exige um ambiente confiável e não comprova por si só a identidade do titular.

- initialize recebe file absoluto novo, account e secret (16 a 512 caracteres). Responde {"initialized":true}. Cofre protegido por scrypt e AES-256-GCM. Guardar cópia cifrada independente e segredo separado.
- enroll também recebe tenant UUID, directory absoluto do diário, destination local novo, stationDirectory conforme visto pela emissora e stationSecret exclusivo. Retorna tenant e enrolled. Entregar o cofre da emissora por canal autenticado e o segredo por via separada. Nunca distribuir o cofre central ou a chave privada.
- No Windows, Provisioner --bind-access recebe por stdin privado {"Vault":"D:\\HouseMix\\station.enc","Password":"<segredo-individual>","Tenant":"<uuid>"}. Vinculação única ao perfil Windows do Host com DPAPI. O arquivo deve permanecer local. Validar a leitura pelo Host após reinício. Em máquina nova, vincular novamente com o segredo original.
- issue usa file, account, secret, tenant, directory, revision, previous e change. Primeira revisão 1 com previous de 64 zeros e change {"kind":"license","enabled":true,"until":null,"modules":["music","programs"]}. Resposta {"revision":1,"digest":"<sha256>"}. A próxima emissão usa o digest anterior. status com os mesmos campos de identificação verifica a cadeia existente e retorna a revisão emitida e o digest. Não confundir emissão com aplicação.
- Outros change usam subject estável. create exige email, password, role e modules. permissions exige role e modules. reset exige password. block e unblock alteram acesso. revoke invalida sessões e permite novo login. Papéis admin, operator e viewer. O papel owner não pode ser atribuído por esse canal. Validade da licença em UTC ISO com milissegundos ou null. Módulos aceitos programs, scripts, music, interactivity, commercial, studio, administration, backup e calendar.
- Erros revision_or_file_exists, access_conflict, invalid_access_event, license_required e admin_denied exigem diagnóstico. Não sobrescrever revisões nem pular números. A presença de um arquivo assinado não garante que o usuário exista ou que o banco possa aplicar a operação.

### Transporte e restauração

O publicador grava <directory>/<tenant>/<revision>.json por hard link local exclusivo. Usar volume compatível. Replicar os arquivos completos em ordem para a pasta de leitura da emissora, com isolamento por cliente e transporte autenticado e cifrado. O mecanismo atual lê um diretório acessível ao Host. Não fornece transporte WAN próprio. Os pacotes usam AES-256-GCM por cliente e assinatura Ed25519. Não há senhas em claro no diário.

O servidor com autoridade ativa aplica lotes de até 100 revisões. Verifica a cada 15 s em repouso e amplia a espera em falha até cinco minutos. Uma estação desconectada usa as últimas políticas locais até o vencimento. Revogações remotas só produzem efeito após aplicação. Comparar revision e digest mais recentes de housemix_access_log por tenant_id com status. Divergência exige suspender novas emissões e reconciliar a cadeia confiável.

Preservar o banco integral incluindo local_operator_accounts, tenant_memberships, housemix_access_log e housemix_access_policy, mídias, configurações, diário completo e cofre da estação. Manter o cofre central separado das reservas de clientes. Restaurar primeiro em isolamento, conferir hashes, cursor, papéis, validade e autoridade exclusiva antes de liberar escrita. Não reutilizar o vínculo DPAPI em outro perfil. As cópias horárias continuam históricas. Plano C permanece desabilitado na operação. A entrega automática entre máquinas e a recuperação do vínculo em Windows real ainda exigem validação.

## 18/12/2026 • Administração visual, entrega e diagnóstico

O módulo Electron exclusivo da administração reside em infra/offline-first/admin/main.cjs. Separado do instalador das emissoras, usa perfil Windows próprio e central.json dentro do userData definido na inicialização. O cadastro local pressupõe pareamento e cofre central criados previamente. Usar caminhos absolutos locais fora de diretórios públicos. Restringir o perfil ao administrador e manter um único emissor autorizado.

```json
{
  "vault": "D:\\HM-Central\\cofre.enc",
  "stations": [
    {
      "name": "Emissora de homologação",
      "tenant": "<uuid-pareado>",
      "directory": "D:\\HM-Central\\diario",
      "destination": "R:\\Replicas\\Emissora"
    }
  ]
}
```

O comando directory do cofre retorna revision, digest, license e accounts a partir dos eventos assinados. O cadastro não inclui senhas nem verificadores. A lista mostra somente sujeitos já registrados no diário. Contas históricas sem evento ainda exigem conciliação. O perfil visual exige nova apresentação do segredo e confirmação nativa para cada emissão. O comando revoke invalida sessões e block impede novos logins.

O processo independente infra/offline-first/admin/distributor.mjs recebe o caminho absoluto do cadastro como argumento. Não requer o segredo do cofre. Cada destino configurado recebe envelopes já cifrados em ordem por UUID. O diretório de destino precisa existir e aceitar criação exclusiva de hard link no próprio volume. A estação deve enxergar o mesmo conteúdo em stationDirectory. O transporte exige conexão autenticada e cifrada sob controle do administrador. Não compartilhar a raiz de todos os clientes com estações individuais. Entradas sem destination seguem com leitura direta da pasta pareada. Não há atribuição automática de endereços.

O distribuidor revalida a última revisão, tenta novamente com espera crescente e reconfere periodicamente a sequência completa. Um destino indisponível não bloqueia os demais. Estado copied indica leitura de retorno dos bytes no destino. A aplicação exige verificação da assinatura na estação e confirmação local. pending sinaliza indisponibilidade, lacuna ou conflito. Não substituir arquivos divergentes. O processo precisa ser iniciado separadamente do console. O cadastro e a inicialização automática nos computadores reais não foram realizados.

GET /v1/operators/database usa autenticação de dispositivo e sessão local de titular ou administrador com módulo administration. Resposta sem cache inclui postgresReady, authority, latest, receipt, capture, imports, devices, connections, activeReads, queuedReads e lastVerifiedBackup. Exemplo parcial de resposta de laboratório

```json
{"postgresReady":true,"authority":{"plan":"A","epoch":"1","frozen":false},"latest":{"revision":"3","applied_at":"2026-12-18T19:20:00Z"},"receipt":{"state":"checked","at":"2026-12-18T19:20:02Z"},"capture":{"state":"ready","cursor":7,"at":"2026-12-18T19:20:01Z"}}
```

receipt indica consulta do diário, recebimento em curso ou falha. capture indica criação de um ponto de saída no principal. Valores nulos significam ausência de evidência neste processo. Um ponto pronto não prova recebimento pela reserva. O resumo de transferência congelada inclui contas locais, vínculos, histórico administrativo e licenças. Atualizar de forma coordenada os componentes de autoridade antes de homologar uma transferência.

## 18/12/2026 • Entrega remota e restauração dos pontos incrementais

O distribuidor agora aceita tls no cadastro central e fingerprint256 por emissora. O destino remoto tem precedência sobre a pasta compartilhada. Cada certificado de cliente deve ser exclusivo. Os caminhos são absolutos no computador que os consome. Configuração ilustrativa sem credenciais

```json
{
  "tls":{"host":"<IP privado do distribuidor>","ca":"D:\\PKI\\clientes.pem","cert":"D:\\PKI\\servidor.pem","key":"D:\\PKI\\servidor.key"},
  "stations":[{"tenant":"<uuid>","directory":"D:\\Central\\Diario","fingerprint256":"<SHA-256 do certificado do cliente>"}]
}
```

No comando enroll, remote recebe origin como https://distribuidor.exemplo.invalid:8080, ca, cert e key com caminhos locais da emissora. O certificado deve corresponder à impressão cadastrada. Usar stationDirectory local exclusivo. Uma vinculação anterior por pasta não muda automaticamente para rede. Manter o perfil e os certificados originais até a conclusão do pareamento. O distribuidor precisa de endereço próprio livre na porta 8080. Não ocupar o endereço do Gateway ou do servidor de operação.

A estação solicita GET /v1/access/next/{revision}/{digest} via TLS 1.3 mútuo. Não há parâmetro para escolher outra emissora. revision e digest representam o último evento confirmado no PostgreSQL. O início usa 0 e 64 zeros. A resposta 200 contém o próximo envelope cifrado e assinado. 204 indica fim da fila, 403 indica cliente ou requisição inválida, 409 indica divergência e 503 indica origem indisponível. A estação valida o envelope, grava uma cópia local exclusiva e aplica a transação. O evento reported registra a posição declarada pelo cliente autenticado. Ele não comprova atendimento ao vivo. A retomada não depende de manter o console visual aberto. Falhas preservam o último estado local.

### Processos independentes do HMD

scripts/build-offline-workers.mjs gera os três módulos Node 22 e manifesto SHA-256 em tmp/hmd-official-1.0.105-remote/workers. O distribuidor recebe o caminho do cadastro. Os dois processos abaixo recebem um único JSON UTF-8 por stdin privado, nunca credenciais na linha de comando.

- restore-received-point.mjs recebe root da reserva, tenant, expected com cursor e digest obtidos da referência confiável, staging com URL PostgreSQL local exclusiva housemix_restore_<32 hex>, mediaParent em volume privado, target B ou C e keyFile. Exige banco novo vazio com schema versionado correspondente. Verifica o ponto mais recente, linhas, arquivos e chaves estrangeiras, grava em diretório exclusivo e mantém a autoridade congelada. Exemplo de saída abreviado {"cursor":3,"rows":61,"files":1,"frozen":true,"target":"B","promoted":false}. Em falha a transação é revertida. Diretórios incompletos devem permanecer isolados. Nunca apontar o HMD a eles.
- automatic-handoff.mjs recebe tenantId, slug, plan, staging, proofDirectory, stateDirectory, nodeKeyFile, adminPublicKeyFile, publicKeys com caminhos de A/B/C e enableC opcional, falso por padrão. Exige destino já congelado, chaves distintas, leitura do identificador do cluster e um único volume compartilhado coerente para as provas. Uma prova assinada pelo servidor anterior deve estar em <tenant>.<epoch>.freeze.json. O processo prepara <tenant>.<epoch>.request.json para o Gateway existente. Aguarda a concessão em <tenant>.authority.json, valida a cadeia, reserva a geração em <tenant>.<epoch>.claim.json e aplica a promoção transacionalmente. Retorna awaiting_grant, active, waiting_for_connection_or_proof ou blocked. O retorno ao principal requer cópia reconciliada, nova geração e nova prova.

A indisponibilidade isolada do primário não gera autorização. A queda abrupta antes do congelamento continua exigindo isolamento verificável. Os testes usaram perfis separados no mesmo computador e concessões do mecanismo de autoridade em laboratório. Falta homologar distribuição de certificados, serviços Windows, volumes físicos, roteamento ao servidor promovido e recuperação após queda elétrica.

## 18/12/2026 • Assunção automática do B por queda brusca do A (época e bloqueio)

Regra. O A nunca deixa de escrever por falta de internet. O B só assume sem confirmação humana quando todas as condições abaixo valem ao mesmo tempo. Sem estação pareada ativa, a promoção automática é recusada (`takeover_requires_workstation`) e resta apenas a transferência de emergência com atestado manual.

1. O banco do B é a réplica restaurada e cercada: `plan=A`, `frozen=true`, `target_plan=B`, sem pendência em `requireReconciledProgramReplica`.
2. O processo de assunção do B (`api/scripts/station-takeover.mjs`, `HOUSEMIX_TAKEOVER_APPROVED=true`) não alcança `/health` do A pela LAN, com certificado fixado, há pelo menos 30 s contínuos (mínimo fixo, não pode ser reduzido).
3. Uma estação de trabalho pareada e ativa no registro do B pede um nonce de uso único (`GET /v1/takeover/nonce`, 60 s) e envia `POST /v1/takeover/attest` com no mínimo 3 sondagens sem resposta do A ao longo de 20 s, a época que viu no A e a impressão digital da chave do A. A estação é autenticada pelo próprio bearer; o servidor é que preenche o identificador dela.
4. A época informada pela estação é igual à época da réplica. Estação que já viu época maior não atesta (`standby_behind`).

Efeito, em uma transação no B. `epoch+1`, `plan=B`, `frozen=false`. Um registro em `housemix_authority_takeovers` (`recorded_role=successor`) guarda o atestado, o ponto de bifurcação (digest, última `sequence` de Programas, último cursor da `sync_outbox`) e a prova `takeover` assinada pela chave Ed25519 do B. A prova liga o hash do atestado. `verifyAuthorityHistory` aceita esse registro no lugar do `freeze`. Repetição com outro nonce devolve o mesmo resultado (`replayed:true`). Uma única assunção por época (chave primária `tenant_id, from_epoch`). O arquivo `activatedFile` informa ao supervisor que a API normal do B deve iniciar com `HOUSEMIX_AUTHORITY_PLAN=B`.

Bloqueio do A antigo.
- A API normal com `HOUSEMIX_AUTHORITY_NODES_FILE` (chaves públicas A e B) devolve `X-HouseMix-Epoch` em toda resposta, recusa escrita com época maior que a sua (`stale_epoch`) e aceita a prova em `X-HouseMix-Takeover` de qualquer cliente.
- O transporte LAN das estações (`desktop/local-program-tls.cjs`) envia a maior época vista e, depois da assunção, a prova. Com `HOUSEMIX_AUTHORITY_SUCCESSOR_URL` e `_CERT_FILE`, o A também consulta `GET /v1/authority/state` do B a cada 10 s. B fora do ar não muda nada no A.
- Prova válida: o A grava `frozen=true`, `target_plan=B`, `superseded_by_epoch`, registra a prova (`recorded_role=superseded`) e passa a recusar escrita (`station_authority_superseded` e trigger `station_authority_frozen`). A API não reinicia nesse estado. Nada é apagado; as escritas do A depois da bifurcação continuam no banco do A para a reconciliação do retorno.
- As estações aprendem o endereço e o certificado do B pelo A (`GET /v1/authority/standby`), guardam em `authority-witness.enc` (safeStorage) e, depois da assunção, pedem reinício para usar a API do B (`HOUSEMIX_AUTHORITY_SUCCESSOR_API_PORT`, padrão 8787).

Risco residual. Numa partição parcial, o A pode seguir atendendo um cliente que ainda não viu a época nova, porque a regra proíbe o autobloqueio do A. Essas escritas ficam preservadas como divergência. Migração aditiva `schema/033_authority_takeover.sql`.

## 19/12/2026 • Retorno do A pelo diário de escritas do B

Diário de linhas. A migração aditiva `schema/034_authority_row_journal.sql` acrescenta à `sync_outbox` as colunas `authority_epoch`, `source_plan` e `journal_seq`. Uma trigger AFTER em cada tabela de negócio cercada por `housemix_authority_fence` grava `aggregate_type='row:<tabela>'`. O registro leva a chave primária, a linha inteira em jsonb (`content` de `housemix_station_media` omitido) e a operação, e usa `idempotency_key = row:<plano>:<época>:<seq>`. Restauração do ponto recebido, cópias de réplica para o B (Programas, interatividade, anúncios) e a aplicação do retorno desligam a trigger na própria transação (`housemix.journal_suppress`), porque essas linhas já estão no diário da origem. Eventos `row:` ficam fora de `/v1/sync/changes` e não podem ser publicados por `/v1/sync/outbox`. A `frozenDigest` ignora as colunas novas e as linhas do diário, então os digests dos pontos antigos continuam compatíveis.

Rotas entre nós. Elas existem apenas com `HOUSEMIX_AUTHORITY_JOURNAL_APPROVED=true` e `HOUSEMIX_AUTHORITY_NODES_FILE`. Cada pedido é assinado com Ed25519 pelo nó, com validade de ±60 s.
- `GET /v1/authority/journal?kind=row|feed` responde paginado e leva a autoridade e a prova de assunção com o ponto de bifurcação.
- `POST /v1/authority/rows` devolve as linhas atuais das chaves pedidas.

Reconciliação no A (`api/return-reconcile.mjs`, processo `api/scripts/return-reconcile.mjs` com `HOUSEMIX_RETURN_APPROVED=true` e sucessor só na LAN com certificado fixado):
1. A divergência é registrada uma única vez em `housemix_return_runs` e `housemix_return_divergence`. Ela abrange as escritas do próprio A na época antiga depois da bifurcação e os eventos de dispositivo do A depois do cursor da bifurcação. Nada é apagado.
2. O diário do B é aplicado em ordem de `journal_seq`. Primeiro o evento é inserido na `sync_outbox` do A com `ON CONFLICT DO NOTHING`, o que impede duplicar. Depois a linha recebe `upsert` só quando `IS DISTINCT FROM`. Uma segunda execução não aplica nada.
3. Os eventos de dispositivo do B (XML, clima, outbox) são copiados com a mesma chave de idempotência.
4. Conflitos: vale a versão do B, a do A fica na divergência. Uma linha que só o A alterou recebe a versão atual do B. Se o B não tiver essa linha, a decisão vai para `housemix_return_pending` como `former_only`.
5. Exclusões feitas pelo B (`successor_deleted`) e conteúdo de mídia (`media_content_required`) não são aplicados automaticamente: ficam em `housemix_return_pending` até decisão humana.
6. Fechamento. Com o B congelado pelo `freezeStation` e prova `frozen`, o processo devolve `pending_approval` enquanto houver pendência aberta. Sem pendência, compara a `frozenDigest`: se for igual, o A passa a `plan=B` na época do B, congelado, com destino A, e devolve `ready_for_handoff`; se for diferente, devolve `digest_mismatch`. O A volta a operar pela transferência planejada já existente (`readyStation`, concessão, `activateStation`, `epoch+1`).

Limites conhecidos:
- Exclusões, linhas só do A e mídia exigem aprovação ou transferência de arquivo.
- `journal_seq` segue a ordem de alocação da sequência. Transações concorrentes no B podem confirmar fora dessa ordem, e a aplicação por chave primária com a versão atual da linha corrige o estado final.
- Um dispositivo cadastrado só no B durante a partição chega como linha normal de `local_devices`. Uma linha dependente aplicada antes do pai falha e a execução para sem gravar.
- Homologação física pendente.
