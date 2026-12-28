<?php
// Same rule as infra/offline-first/api/music-match.mjs (checked by the test): one key for every way of writing a song.
function nx_plano(string $v): string {
  $v = mb_strtolower($v, 'UTF-8');
  if (class_exists('Normalizer')) { $d = Normalizer::normalize($v, Normalizer::FORM_D); if ($d !== false) $v = preg_replace('/\p{M}+/u', '', $d); }
  else $v = strtr($v, ['á'=>'a','à'=>'a','ã'=>'a','â'=>'a','ä'=>'a','é'=>'e','è'=>'e','ê'=>'e','ë'=>'e','í'=>'i','ì'=>'i','î'=>'i','ï'=>'i','ó'=>'o','ò'=>'o','õ'=>'o','ô'=>'o','ö'=>'o','ú'=>'u','ù'=>'u','û'=>'u','ü'=>'u','ç'=>'c','ñ'=>'n']);
  return $v;
}
function nx_limpo(string $v): string { return trim(preg_replace('/[^\p{L}\p{N}]+/u', ' ', preg_replace("/['’`´]/u", '', $v))); }
function nx_titulo(string $v): string {
  $v = nx_plano($v);
  $versao = '(?:ao vivo|live|acustic[oa]|acoustic|remix|radio edit|edit|version|versao|remaster(?:ed|izado)?|deluxe|bonus|feat|ft|part|participacao|com )';
  $v = preg_replace('/[\(\[][^\)\]]*\b' . $versao . '[^\)\]]*[\)\]]/u', ' ', $v);
  $v = preg_replace('/\s[-–—]\s[^-–—]*\b' . $versao . '.*$/u', ' ', $v);
  $v = preg_replace('/\s(?:feat|ft|part)\b\.?\s.*$/u', ' ', $v);
  return nx_limpo($v);
}
function nx_artista(string $v): string {
  $v = nx_plano($v);
  $partes = preg_split('/\s*(?:[\/,;&+|]|\b(?:feat|ft|part|participacao)\b\.?|\s(?:e|and|x|com|with|vs)\s)\s*/u', $v);
  $partes = array_values(array_unique(array_filter(array_map('nx_limpo', $partes), fn($p) => $p !== '')));
  sort($partes, SORT_STRING);
  return implode('+', $partes);
}
// Another recording of the same song keeps its own key ("~vivo"), joined to the original until someone separates it.
function nx_variante(string $v): string {
  $v = nx_plano($v);
  if (!preg_match('/[\(\[]|\s[-–—]\s/u', $v)) return '';
  $resto = preg_replace('/^[^\(\[]*?(?=[\(\[]|\s[-–—]\s)/u', '', $v);
  if (preg_match('/\b(?:ao vivo|live)\b/u', $resto)) return '~vivo';
  if (preg_match('/\b(?:acustic[oa]|acoustic)\b/u', $resto)) return '~acustico';
  return preg_match('/\bremix\b/u', $resto) ? '~remix' : '';
}
function nx_chave(string $artista, string $musica): string {
  $a = nx_artista($artista); $t = nx_titulo($musica);
  if ($t === '') return $a === '' || ($t = nx_limpo(nx_plano($musica))) === '' ? '' : $a . '|' . $t;
  return $a === '' ? '' : $a . '|' . $t . nx_variante($musica);
}
function nx_base(string $chave): string { return explode('~', $chave, 2)[0]; }
