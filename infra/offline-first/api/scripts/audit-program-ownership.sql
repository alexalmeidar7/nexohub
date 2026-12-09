-- Inspect the restored database using a read-only session. Output aggregates only.
BEGIN READ ONLY;
WITH owners AS (
  SELECT user_id, count(*) AS station_count
  FROM public.empresa_config
  GROUP BY user_id
)
SELECT count(*) AS programs,
       count(DISTINCT p.user_id) AS distinct_owners,
       count(*) FILTER (WHERE o.station_count = 1) AS single_company_candidate,
       count(*) FILTER (WHERE o.station_count IS NULL) AS missing_company,
       count(*) FILTER (WHERE o.station_count > 1) AS ambiguous_company,
       count(*) FILTER (WHERE p.variavel OR p.data_variavel IS NOT NULL) AS variable_schedule,
       count(*) FILTER (WHERE p.apresentador_id IS NOT NULL
                          OR cardinality(p.apresentadores_ids) > 0) AS presenters,
       count(*) FILTER (WHERE coalesce(nullif(p.selo, ''), nullif(p.capa, ''),
                                        nullif(p.thumb, '')) IS NOT NULL) AS media,
       count(*) FILTER (WHERE p.deleted_at IS NOT NULL) AS soft_deleted
FROM public.programas p
LEFT JOIN owners o USING (user_id);

WITH presenter_links AS (
  SELECT p.id AS program_id, p.user_id, linked.presenter_id
  FROM public.programas p
  CROSS JOIN LATERAL (
    SELECT DISTINCT presenter_id
    FROM unnest(array_prepend(p.apresentador_id, p.apresentadores_ids)) AS ids(presenter_id)
    WHERE presenter_id IS NOT NULL
  ) linked
)
SELECT count(*) AS presenter_links,
       count(*) FILTER (WHERE a.id IS NULL) AS missing_presenters,
       count(*) FILTER (WHERE a.user_id IS DISTINCT FROM l.user_id AND a.id IS NOT NULL)
         AS different_owner
FROM presenter_links l
LEFT JOIN public.apresentadores a ON a.id = l.presenter_id;

SELECT count(*) FILTER (WHERE dias_semana IS NULL OR cardinality(dias_semana) = 0) AS empty_weekdays,
       count(*) FILTER (WHERE nullif(btrim(estudio), '') IS NULL) AS empty_studio,
       count(*) FILTER (WHERE horario_inicio !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
                           OR horario_fim !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$')
         AS unsupported_time,
       count(*) FILTER (WHERE data_variavel IS NOT NULL) AS with_variable_date
FROM public.programas;

SELECT count(*) AS inbound_foreign_keys,
       count(*) FILTER (WHERE NOT convalidated) AS unvalidated
FROM pg_constraint
WHERE contype = 'f' AND confrelid = 'public.programas'::regclass;
ROLLBACK;
