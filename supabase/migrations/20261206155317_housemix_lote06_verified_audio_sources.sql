UPDATE public.empresa_config e
SET audio_stream_api_url = regexp_replace(s.url, '/stream$', '/status-json.xsl'),
    audio_stream_xpath = '//icestats/source/listeners'
FROM public.streaming_channels s
WHERE s.user_id=e.user_id AND s.active=true AND s.type='audio_live'
  AND s.url IN ('https://radio.saopaulo01.com.br:10895/stream','https://radio.saopaulo01.com.br:10766/stream')
  AND nullif(trim(e.audio_stream_api_url),'') IS NULL
  AND nullif(trim(e.audio_stream_xpath),'') IS NULL
  AND (SELECT count(*) FROM public.streaming_channels c WHERE c.user_id=e.user_id AND c.active=true AND c.type='audio_live')=1;
