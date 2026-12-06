# Lote 05 — pendências reais do backend

A instalação local não altera o Supabase de produção. Confirmado por consultas somente leitura em 06/12/2026:
- infomusic: somente SELECT em RLS. Os grants existem, mas não bastam. music_curiosity_catalog ainda não existe.
- Coletor: última execução 15:15 UTC retornou HTTP 200, checked=5, recorded=0, skipped=5. A tabela audiencia_amostras tem zero registros. O cron dispara; o código remoto antigo descarta configurações sem fontes de estatística.
- Histórico consolidado de enquetes/batalhas ainda não existe. O título e a separação de históricos na UI não dependem da publicação.

## Curiosidades
Reconciliar a migration existente 20261203203500_housemix_music_authority.sql (inclui RLS, catálogo e trigger) com o estado remoto. Para liberar apenas a gravação, a minuta housemix-lote05-curiosidades-permissoes.sql é uma alternativa mínima e aditiva; gerar uma migration versionada antes de aplicar, verificar a autorização por emissora, backup e políticas. Não inserir registros fictícios em produção. Confirmar uma importação real do usuário e a persistência após reabrir.

## Audiência
Publicar collect-audience junto com _shared/audience-discovery.ts dos lotes anteriores e os ajustes do Lote 05. Verificar resposta HTTP do cron em net._http_response, e amostras por emissora. A descoberta tenta formatos públicos Icecast/SHOUTcast nos domínios conhecidos. Para HLS/YouTube sem estatísticas públicas, precisa da API autorizada do provedor; link de reprodução não implica contador de espectadores. Não inventar valores nem tratar ausência como zero. Não foi possível acessar os endpoints reais a partir deste ambiente; diagnóstico de disponibilidade dos provedores permanece pendente.

## Votações
A minuta anterior de histórico precisa ser revisada antes de publicar: manter originais e resultados, sem exclusão automática. A janela de 30 registros é aplicada pelo relatório. Não executar SQL do lote 04 automaticamente; exige revisão de retenção e regras AGENTS.md.
