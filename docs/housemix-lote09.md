HOUSE MIX — LOTE 09 — 06/12/2026
Execute APLICAR.bat na pasta extraída. O instalador atua apenas na pasta oficial, exige Lote 08, valida TypeScript/Vitest e reverte suas próprias mudanças em caso de falha. Não publica automaticamente.

1. Ranking de músicas curtidas: três colunas, por emissora, uma curtida por ouvinte/música. A RPC e o canal privado constam da migration 20261206175226, registrada em produção. Se a RPC estiver indisponível, o painel exibe erro.
2. Login Google Web: permanece nos perfis, não dispara novamente a tela inicial. TV mantém fluxo existente.
3. Chat Web: mensagens e campo de envio direto; sem QR; autenticados somente para escrever. TV preservada.
4. Cenário: preview sticky com altura limitada a 32vh; abas compactas, controles de posição e zoom.
5. Degradê automático da capa: crossfade 1,8s; requer CORS da capa, fallback para última paleta válida.
6. Movimento do locutor: opcional, 500px de excursão total, ciclo 30s; edição preserva a posição-base.
7. Logos: ciclo 6s, crossfade 650ms.
8. Espectro: barras, onda, espelhado; largura total, altura, posição e cor. Usa Web Audio do streaming registrado, ganho zero para evitar som duplicado. CORS, formato de stream e autorização de autoplay precisam permitir análise; não simula áudio. Se bloqueado, clique no cenário para iniciar. A fonte é incluída na função public-cenario-data (publicação necessária).
9. Presets de programa: escolha programa e Vincular setup; ajustes ficam na configuração JSON do mesmo cenário. O link permanece igual; na troca de programa aplica o preset pelo ID. Salvar cenário confirma persistência. Função pública precisa ser publicada para links vMix e novos campos.
10. Locutor: broadcast de invalidação após INSERT/UPDATE/DELETE, sem dados privados; recarrega imediatamente, fila evita sobreposição; atualiza promoção selecionada; reconexão consulta dados novamente. SQL precisa ser publicado; verificar propagação real em duas sessões e imagens substituídas na mesma URL. Não promete latência zero em rede.
11. Enquete: pergunta bold, respostas regular, votos light.

Backend: publicar a migration 20261206182429 do Locutor e as funções public-cenario-data e public-promo-data pelo fluxo protegido. A migration do ranking já está registrada em produção. Testar no navegador real o login, envio de chat, alternância programada, CORS do espectro, imagens e sincronização. Audiência de vídeo continua pendente do lote anterior.
