# Homologação física do House Mix Offline First

## Validação adicional da R5

1. Em rede isolada, provisionar a autoridade conforme NEXO_BACKUP_INTEGRACAO.md. No computador central, instalar com a opção I do BAT elevado. Reiniciar sem internet e sem abrir a interface. Confirmar HouseMixNexoBackup em execução e consultar o status por HTTPS autenticado.
2. Descobrir a emissora pelo e-mail do responsável. Conferir a identidade retornada e a recusa sem autorização. Verificar os bytes do primeiro ponto, interromper o link, restaurar a conexão e conferir o incremental e os hashes no destino.
3. Comparar writer e serving com uma operação autenticada no House Mix. Verificar expiração após 30 segundos sem atividade. Em contingência controlada, confirmar a recusa de desativação da reserva em uso. Registrar horários, cursores e evidências sem segredos.
4. Repetir os testes anteriores em máquinas isoladas. Interromper a homologação em caso de divergência ou dupla escrita. Preservar as cópias e os históricos.

## Procedimento prioritário para a R4

1. Reservar uma máquina de teste para A e outra para o Nexo Backup. Usar exclusivamente cópias autorizadas em ambiente isolado. Conferir o hash do ZIP e extrair todo o pacote em cada máquina. Não apontar para dados ou serviços de produção.
2. Em A instalar Desktop com D. Usar S somente com um perfil Windows de ensaio novo. Usar R apenas para o perfil provisionado pelo piloto e validar a origem antes de iniciar. Não tentar provisionar por cima de outra instalação. Para o Locutor escolher L em uma estação de ensaio.
3. Preparar as chaves, os certificados, a configuração das estações e as variáveis indicadas em NEXO_BACKUP_INTEGRACAO.md. No computador central a opção N executa o Gateway fornecido sem interface gráfica. Não executar simultaneamente uma segunda cópia dele. Fechar a interface do aplicativo de gestão mantendo o processo de serviço em execução. Confirmar acesso HTTPS pelo processo autorizado e rejeição de token inválido.
4. No Nexo Backup selecionar B, concluir o desafio, configurar a pasta do cliente e ativar. Confirmar o isolamento entre duas estações de teste e que C inicia desabilitado. Verificar que a tentativa de desligar A é recusada. Não usar o script de cópia da R2 ou os destinos legados da R3 em paralelo com o canal Nexo.
5. Registrar cursor e hashes da estação. Suspender B enquanto A atende e criar duas alterações de ensaio em ciclos separados de captura. A deve permanecer disponível. Religar B, conferir os pontos intermediários e aguardar a igualdade dos cursores. Confirmar zero bytes de novos objetos em um ciclo sem alterações. Verificar também uma cópia histórica horária e a restauração em instalação separada.
6. Com as duas cópias conciliadas, ensaiar somente a transferência assinada. Verificar o congelamento local e a autoridade do destino antes de transferir tráfego. Tentar desligar a reserva que estiver atendendo e exigir a recusa. Retornar ao A com provas novas e comparar registros e mídias. A falha brusca sem prova de isolamento não admite promoção automática nesta versão. Não ensaiar C em produção.
7. Reiniciar Windows sem internet, registrar quais processos voltam automaticamente, confirmar novo login e executar o roteiro de operação e vMix abaixo. Preservar evidências sem chaves ou tokens. Qualquer lacuna mantém o aceite suspenso.

## Referências das revisões anteriores

Na R4 as instruções de replicação das revisões anteriores se aplicam somente a ambientes legados não gerenciados pelo Nexo Backup. O contrato da R4 tem prioridade.

**Uso restrito a uma rede de ensaio.** O pacote instala Desktop e Locutor em perfis separados. Requer operador local, certificados e convites da mesma emissora. Não contém acervo. Não conectar à produção ou cortar a internet da emissora.

Na revisão R3, instalar primeiro o Desktop em máquina isolada, em conta Windows de ensaio nova. Escolher S no BAT e informar a pasta que contém o executável instalado e a subpasta resources. A rotina verifica hashes, valida o schema e solicita o nome da emissora. Ela recusa perfil de banco preexistente. Manter o console aberto para o Host. Digitar STOP para encerrar. Usar R na mesma conta para retomar após reiniciar. Se houver falha parcial, preservar o perfil para diagnóstico. Não usar S para atualizar servidores. O provisionamento real e a partida antes do login ainda exigem ensaio.

### R3 — banco e arquivos das reservas

No laboratório, habilitar o backup local autorizado com o pg_dump compatível e a chave protegida do servidor. Configurar HOUSEMIX_FULL_MIRROR_APPROVED=true, HOUSEMIX_FULL_MIRROR_B e HOUSEMIX_FULL_MIRROR_C com caminhos absolutos distintos de compartilhamentos restritos a cada reserva. HOUSEMIX_BACKUP_TRANSFER_BUDGET_BYTES limita a transferência por ciclo por reserva. Prever espaço para o histórico de cópias completas a cada hora. Não há expurgo automático. O processo verifica o recibo local a cada minuto, com nova tentativa em dois minutos após erro. Conferir o mesmo identificador nos arquivos .files.gcm, .pgdump.gcm e nos dois recibos de cada reserva. A pasta de mídia exigida pelo backup é ProgramFiles/House Mix Desktop/arquivos_locais/SLUG. Sem essa origem o par fica incompleto. A cópia periódica não garante recuperação das gravações entre dois backups. Nunca promover apenas porque os arquivos chegaram.

### R3 — acervo

Usar uma exportação local autorizada e um destino vazio protegido por criptografia e controle de acesso. As cópias de conteúdo têm os bytes originais. Preservar o inventário de origem como índice dos IDs, versões e caminhos. O formato JSON tem tenant com UUID da emissora e objects com uma entrada por ID. Cada entrada exige tenant, id textual, path relativo com barras normais e sha256 hexadecimal minúsculo atestado na origem.

Na pasta resources/runtime do Desktop, executar no PowerShell

~~~powershell
& .\node\node.exe .\tools\housemix-acervo.mjs $inventario $origem $destino
& .\node\node.exe .\tools\housemix-acervo.mjs $inventario $origem $destino --copy
~~~

O primeiro comando só verifica. O segundo acrescenta blobs e recibos sem substituir conteúdo divergente. Repetir a verificação e exigir código zero. Código 2 indica pendências. O identificador do relatório é o SHA-256 do JSON compacto da lista [tenant,id,path,sha256]. Comparar hashes e vínculos antes de integrar ao catálogo. Ausência de ETag coincidente não confirma perda.

Para copiar o diário de Programas, configurar no ambiente protegido HOUSEMIX_BACKUP_TENANT_ID, HOUSEMIX_BACKUP_KEY em hexadecimal de 64 caracteres, HOUSEMIX_JOURNAL_REPLICA_APPROVED=true e HOUSEMIX_JOURNAL_REPLICA_MAX_BYTES como orçamento por ciclo por destino. Usar HOUSEMIX_JOURNAL_REPLICA_SOURCE para a pasta de lotes cifrados v2 já alimentada pelo backup, HOUSEMIX_JOURNAL_REPLICA_B e HOUSEMIX_JOURNAL_REPLICA_C para duas pastas exclusivas existentes. Usar caminhos absolutos sem redirecionamento. Executar sync-reserves.mjs com o node.exe da pasta resources/runtime/node. Conferir cursores e bytes por destino. Interromper com Ctrl+C. A cópia não promove servidores nem aplica os lotes no banco.

1. Registrar versão e SHA-256 do ZIP, identificação dos hosts e horário. Conferir o hash externo antes da extração. Extrair em pasta nova, executar Instalar-Homologacao.bat e escolher D ou L em cada máquina. Se a verificação falhar, parar. Não substituir a instalação operacional.
2. Usar um convite exclusivo por estação e conferir a impressão digital do certificado por canal independente. Parear, entrar como operador e confirmar a emissora. Com outro perfil, verificar a rejeição de acesso cruzado. Não registrar senhas nem tokens.
3. No laboratório, isolar a saída de internet mantendo a LAN. Reiniciar A e as estações. Verificar o início do PostgreSQL, Host, API e Desktop, novo login, programas, agenda, imagens, histórico, operação do Locutor e reconexão do Realtime. Anotar o tempo e os erros. Qualquer exigência de autenticação remota reprova o cenário.
4. No vMix de teste, carregar os dois XMLs e artes, conferir os hashes e o Teleprompter. Executar uma sequência com o renderizador fechado após o disparo. Depois, programar uma ação futura e fechar a interface antes do horário. Exigir execução única e ordenada mesmo em atualização. O segundo cenário continua pendente.
5. Para os Players, restabelecer apenas a internet necessária ao Gateway e streaming, mantendo o Supabase bloqueado no laboratório. Testar um pareamento novo e um existente em Web, Mobile, Preview e TV. Conferir música, capas, ADS, Smart Sync, Buffer, Break, Background, transições, voto, chat e reconexão. Uma sessão anterior não prova o primeiro acesso.
6. Em cópias descartáveis e reconciliadas, conferir backup restaurável, contagens, IDs, vínculos, configurações, mídias e históricos por domínio. Simular partição com A ativo. Não promover B sem prova de isolamento de A, digest coincidente e nova autoridade assinada. Repetir B→C e C→A. Exigir um único escritor e nenhum evento perdido ou duplicado. Se houver divergência, suspender promoções e preservar todas as cópias.
7. Registrar por cenário máquina, versão, horário, resultado, evidência e responsável. Medir bytes e requisições por origem, módulo e cache em janelas equivalentes. Conservar os logs sem dados privados. Qualquer falha crítica mantém a produção atual e impede o corte do Supabase. Encerrar o piloto fechando os perfis de teste e preservando as evidências.

## Pré-requisitos do servidor de teste

O BAT confere os instaladores e permite escolher um cliente por vez. O instalador de homologação não provisiona o servidor, não cria operadores e não instala o Gateway. Não instalar em um Host operacional. Os executáveis desta rodada não têm assinatura de editor. Verificar o SHA-256 do ZIP contra o valor recebido separadamente.

### Agendamento nativo

O serviço da API deve ficar ativo mesmo com todas as janelas fechadas. Usar um perfil exclusivo para a simulação e um vMix sem saída para o ar. Configurar a autoridade aprovada e conferir o tenant, o plano e a geração no banco de teste. Usar um arquivo JSON local autorizado, com acesso restrito ao serviço, contendo os campos abaixo.

| Campo | Origem |
|---|---|
| tenantId, plan, epoch | Emissora, plano e geração ativa. Usar texto para a geração |
| base, studio | URL do vMix da LAN e nome do estúdio de teste |
| programas | Registros com id, horario_inicio e dias_semana |
| presets | Registros com id, programa_id, commands e custom_horario opcional |
| buttons | Registros com id, horario, dias_semana, estudio e commands |

Usar as chaves de entrada reconhecidas pelo vMix de ensaio. Os comandos seguem o formato fn, input, value, extraValue e enabled. A API lê o arquivo ao iniciar. Definir HOUSEMIX_VMIX_FILE e HOUSEMIX_VMIX_RECEIPTS como caminhos absolutos, HOUSEMIX_VMIX_SHA256 como hash SHA-256 hexadecimal minúsculo do arquivo aprovado e HOUSEMIX_VMIX_SCHEDULER=true. Ativar a mesma indicação nos Desktops de controle para desligar o relógio legado. Não manter outro agendador ativo no estúdio. As credenciais opcionais HOUSEMIX_VMIX_USERNAME e HOUSEMIX_VMIX_PASSWORD pertencem ao serviço e não devem constar do arquivo nem circular pelo chat.

Conferir recibos na pasta persistente. Uma linha com claimed sem confirmação exige conciliação manual no vMix. Não repetir o comando às cegas. O horário é o de Brasília. A troca de plano ou geração invalida a agenda anterior. O carregamento de um arquivo novo requer reinício controlado do serviço. Não há importação automática de toda a configuração legada nem garantia de disparos durante a parada do serviço.

### Convite para votação

Em ambiente HTTPS habilitado para a emissora, publicar a rota /housemix-votar/SLUG no aplicativo Web e o proxy /housemix-gateway com o escopo correto. Incluir o slug em VITE_HOUSEMIX_LISTENER_STATIONS durante a compilação web. No console administrativo autorizado do servidor de teste, com a autoridade e a chave local de pareamento configuradas, executar node infra/offline-first/api/scripts/issue-listener-invite.mjs. O convite vale dois minutos e pode ser resgatado uma vez. Não enviá-lo por URL, log ou relatório.

Colar o convite no dispositivo de teste, votar, conferir o resultado, testar a recusa do mesmo convite em outro dispositivo e sair. A credencial se limita à votação. Ela não concede acesso ao cadastro, à administração nem à conta Google. O teste de pareamento completo do aplicativo continua separado.
