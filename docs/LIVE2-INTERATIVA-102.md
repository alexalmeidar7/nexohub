# Interativa FM • LIVE2 • HMD 1.0.102

## Verificação sem alterações

Execute Diagnostico-LIVE2-102.ps1 com a mesma conta Windows usada pelo HMD. O script confere 40 arquivos do runtime pelo SHA-256, sem abrir credenciais, consultar bancos ou acessar a internet. O caminho padrão é C:\Program Files\House Mix Desktop\resources\runtime. Em outro caminho, informe o parâmetro -Runtime com o caminho efetivo. A versão deve ser 1.0.102. Uma versão diferente requer outra referência.

1. Se surgir qualquer divergência, interrompa o preparo e confira a instalação. Não reinstale nem apague arquivos como tentativa de correção.
2. Se PG_VERSION e a credencial existirem, não prepare outro servidor. Se a porta 55433 estiver fechada, verifique se o HMD foi aberto na conta correta. Verifique localmente o fim do arquivo %LOCALAPPDATA%\HouseMix\OfflineFirst\managed-postgres\postgres.log. Não compartilhe senhas, arquivos .bin nem logs integrais.
3. Se houver dados parciais, outra conta Windows usada pelo HMD, certificado prévio ou porta ocupada sem identificação, pare para reconciliar as instalações. Não crie uma segunda base. O script avalia apenas o perfil corrente.
4. Se for uma instalação nova, confira os backups recuperáveis dos dados da emissora, mídias, configurações e arquivos_locais antes da preparação. Faça o procedimento fora do horário de operação ao vivo.

## Preparar somente a base

No HMD do LIVE2, saia da conta do aplicativo para voltar à tela de login. Não saia da sessão Windows. Abaixo de Entrar, expanda Configurar este computador como servidor local. Digite Interativa FM em Nome da emissora. Clique em Preparar servidor. Confirme o nome. Para um primeiro teste no LIVE2, deixe o pareamento desmarcado. Se a rede privada da rádio já estiver validada e houver necessidade de pareamento, marque Permitir o pareamento de estações na rede privada da rádio. Confirme Preparar servidor e aguarde até cinco minutos.

A mensagem PostgreSQL local preparado. O House Mix está iniciando o servidor. confirma a preparação. Repita o diagnóstico. Espere credencial, PG_VERSION e porta em escuta. Certificado só é esperado se o pareamento tiver sido preparado. Mesmo com todos esses sinais, a API e a autenticação ainda precisam ser validadas. A seleção de principal na sincronização online é independente.

Sem o assistente, verifique versão, conta Windows, credencial e eventual pareamento prévio como estação. Não limpe o perfil. Se o preparo falhar, rode novamente apenas o diagnóstico. Continue a usar o login online habitual.

## Etapa técnica separada, sem alteração da produção

O instalador não entrega um assistente de importação ou de entrada em operação do Plano A. Antes de qualquer escrita, conferir um backup restaurável e a identidade da emissora. O nome digitado cria um cadastro local com identificador novo. Não deduzir o proprietário ou a emissora pelo nome.

1. Restaurar uma exportação autorizada em PostgreSQL isolado, separado do LIVE2 e da produção. Os importadores esperam origem local nexohub_restaurado_AAAAMMDD. Conferir os IDs da emissora e do titular na origem e o tenant recém-criado no destino. Usar credenciais de leitura na cópia de origem e canal protegido para os segredos.
2. No projeto técnico, usar infra/offline-first/api/scripts/import-station-programs.mjs e import-station-music.mjs primeiro com --preview. Conferir HOUSEMIX_IMPORT_SOURCE_URL, HOUSEMIX_IMPORT_TENANT_ID, HOUSEMIX_IMPORT_STATION_ID e HOUSEMIX_IMPORT_OWNER_ID. Para mídias, validar a origem, o manifesto, seu SHA-256 e os limites de bytes. O preview não valida sozinho todas as tabelas de destino.
3. Ensaiar --apply e depois --incremental em destino isolado e autorizado. Comparar IDs, quantidades, relações, histórico, configurações, tamanhos e hashes de conteúdo. Conferir duplicidades e os módulos sem cobertura. Não concluir perda apenas por ETag. Registrar e resolver divergências antes de autorizar a carga no LIVE2. Nenhum desses comandos foi executado para a Interativa.
4. Para o piloto, preparar operador local, registrar o equipamento com o papel primary_server e verificar se já existe autoridade antes de inicializar A. Os utilitários issue-enrollment-token.mjs e station-authority.mjs pertencem ao projeto técnico. Preservar as chaves no perfil correto. Não forçar flags de ambiente nem permitir que duas bases recebam gravações operacionais independentes.
5. Em janela de homologação, validar login local, leitura da programação real, reprodução, API autenticada, autoridade A e atendimento observado. Verificar o pareamento TLS de uma estação secundária, reinício do LIVE2 e uso sem internet em ambiente controlado. Manter o Supabase ativo e a origem online como referência até aprovação. Não promover uma base vazia ou parcial.
