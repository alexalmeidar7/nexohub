-- MINUTA PARA REVISAO E MIGRATION POSTERIOR. NAO EXECUTAR PELO BAT.
-- Aplicar somente apos revisao de esquema e autorizacao da publicacao.
-- A migration de autoridade musical 20261203203500_housemix_music_authority.sql
-- ja contem a correcao RLS de infomusic, por emissora. Revisar/aplicar no fluxo de backend.
-- O coletor collect-audience e o shared audience-discovery devem ser publicados juntos.
-- Arquivo independente das tabelas de votacao: mantem os ultimos 30 resultados por emissora e modalidade.
BEGIN;
CREATE TABLE IF NOT EXISTS public.housemix_interaction_history (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('poll','battle')),
 event_id uuid NOT NULL,
 ended_at timestamp without time zone NOT NULL,
 row_data jsonb NOT NULL,
 PRIMARY KEY(user_id,kind,event_id)
);
ALTER TABLE public.housemix_interaction_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.housemix_interaction_history FROM anon,authenticated;
GRANT SELECT ON public.housemix_interaction_history TO authenticated;
DROP POLICY IF EXISTS housemix_history_owner_read ON public.housemix_interaction_history;
CREATE POLICY housemix_history_owner_read ON public.housemix_interaction_history FOR SELECT TO authenticated USING(user_id=(select public.current_tenant_user_id()));
CREATE INDEX IF NOT EXISTS housemix_history_recent_idx ON public.housemix_interaction_history(user_id,kind,ended_at DESC,event_id);
CREATE OR REPLACE FUNCTION housemix_report_private.archive_finished_votes() RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 WITH events AS (
  SELECT p.user_id,'poll'::text kind,p.id,p.data_enquete AS d,p.horario_inicio AS h,p.horario_fim AS f,
   jsonb_build_object('id',p.id,'title',p.pergunta,'date',p.data_enquete,'start',p.horario_inicio,'end',p.horario_fim,'choices',
    coalesce((select jsonb_agg(jsonb_build_object('label',a.answer,'votes',coalesce(v.n,0)) order by a.idx)
      from (select answer,(row_number() over(order by ord)-1)::integer idx from unnest(array[p.resposta1,p.resposta2,p.resposta3,p.resposta4]) with ordinality as x(answer,ord) where nullif(btrim(answer),'') is not null) a
      left join (select answer_index,count(distinct voter_id) n from public.player_poll_votes where poll_id=p.id group by answer_index) v on v.answer_index=a.idx),'[]'::jsonb)) AS payload
  FROM public.enquetes_agendadas p
  UNION ALL
  SELECT b.user_id,'battle',b.id,b.data_batalha,b.horario_inicio,b.horario_fim,
   jsonb_build_object('id',b.id,'title',coalesce(b.artista1_musica,'')||' × '||coalesce(b.artista2_musica,''),'date',b.data_batalha,'start',b.horario_inicio,'end',b.horario_fim,'choices',
    jsonb_build_array(jsonb_build_object('label',coalesce(b.artista1_musica,'Música 1'),'artist',b.artista1_nome,'image',b.artista1_imagem,'votes',v.n1),jsonb_build_object('label',coalesce(b.artista2_musica,'Música 2'),'artist',b.artista2_nome,'image',b.artista2_imagem,'votes',v.n2)))
  FROM public.batalhas_agendadas b CROSS JOIN LATERAL (SELECT count(distinct voter_id) FILTER (WHERE choice=1) n1,count(distinct voter_id) FILTER (WHERE choice=2) n2 FROM nexo_tv_private.battle_votes_v24 WHERE battle_id=b.id) v
 ), parsed AS (
  SELECT *, CASE WHEN h ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' AND f ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' THEN d+f::time + CASE WHEN f::time<h::time THEN interval '1 day' ELSE interval '0' END END AS ended
  FROM events WHERE user_id IS NOT NULL
 ), recent AS (
  SELECT *,row_number() OVER(PARTITION BY user_id,kind ORDER BY ended DESC,id DESC) AS rn FROM parsed WHERE ended < date_trunc('minute',now() AT TIME ZONE 'America/Sao_Paulo')
 )
 INSERT INTO public.housemix_interaction_history(user_id,kind,event_id,ended_at,row_data)
 SELECT user_id,kind,id,ended,payload FROM recent WHERE rn<=30
 ON CONFLICT(user_id,kind,event_id) DO NOTHING;
 -- Retain every historical snapshot; report reads the latest 30.
END $$;
REVOKE ALL ON FUNCTION housemix_report_private.archive_finished_votes() FROM PUBLIC,anon,authenticated;
-- Existing pg_cron runs under the migration owner. Verify job ownership and permissions before enabling.
SELECT cron.schedule('housemix-interaction-history-every-minute','* * * * *','SELECT housemix_report_private.archive_finished_votes()');
COMMIT;
