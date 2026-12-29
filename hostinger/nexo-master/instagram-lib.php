<?php
// Instagram of the stations: each one authorizes its own account, once, in the page of Instagram. The key of Nexo's app
// and the permissions of the accounts stay here, in the protected folder; the House Mix never receives them.
declare(strict_types=1);
const IG_VOLTA = 'https://housemix.nexobrasil.net/nexo-master/instagram.php';
const IG_PEDE = 'instagram_business_basic,instagram_business_content_publish';
function igTabelas(PDO $db): void {
  $db->exec("CREATE TABLE IF NOT EXISTS ig_pedidos(estado TEXT PRIMARY KEY,estacao TEXT NOT NULL,quando INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ig_contas(estacao TEXT PRIMARY KEY,conta TEXT NOT NULL,usuario TEXT NOT NULL,nome TEXT NOT NULL,foto TEXT NOT NULL,permissao TEXT NOT NULL,vence INTEGER NOT NULL,renovada INTEGER NOT NULL,ligada TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ig_envios(id TEXT PRIMARY KEY,estacao TEXT NOT NULL,tipo TEXT NOT NULL,legenda TEXT NOT NULL,imagem TEXT NOT NULL,situacao TEXT NOT NULL,publicacao TEXT NOT NULL DEFAULT '',link TEXT NOT NULL DEFAULT '',motivo TEXT NOT NULL DEFAULT '',quando TEXT NOT NULL)");
}
function igApp(string $pasta): ?array { $j = json_decode((string) @file_get_contents($pasta . '/instagram.json'), true); return is_array($j) && preg_match('/^\d{8,25}$/', $j['id'] ?? '') && preg_match('/^[a-f0-9]{20,80}$/i', $j['segredo'] ?? '') ? $j : null; }
function igCofre(string $pasta): string { $f = $pasta . '/instagram.cofre'; $k = @file_get_contents($f); if (!is_string($k) || strlen($k) !== 32) { $k = random_bytes(32); file_put_contents($f . '.tmp', $k); @chmod($f . '.tmp', 0600); rename($f . '.tmp', $f); } return $k; }
function igFechar(string $pasta, string $v): string { $n = random_bytes(12); $c = openssl_encrypt($v, 'aes-256-gcm', igCofre($pasta), OPENSSL_RAW_DATA, $n, $t); return base64_encode($n . $t . $c); }
function igAbrir(string $pasta, string $v): string { $b = (string) base64_decode($v, true); if (strlen($b) < 29) return ''; return (string) openssl_decrypt(substr($b, 28), 'aes-256-gcm', igCofre($pasta), OPENSSL_RAW_DATA, substr($b, 0, 12), substr($b, 12, 16)); }
/** [code of the answer, body]. The permission goes in the body or in the header, never in a log. */
function igPedir(string $metodo, string $url, array $campos = []): array {
  if ($t = getenv('NX_INSTAGRAM')) $url = preg_replace('#^https://(api|graph)\.instagram\.com#', $t . '/$1', $url);
  $texto = http_build_query($campos); if ($metodo === 'GET' && $texto !== '') { $url .= (str_contains($url, '?') ? '&' : '?') . $texto; $texto = ''; }
  $r = @file_get_contents($url, false, stream_context_create(['http' => ['method' => $metodo, 'timeout' => 25, 'ignore_errors' => true, 'follow_location' => 0, 'header' => "Content-Type: application/x-www-form-urlencoded\r\nAccept: application/json\r\n"] + ($texto === '' ? [] : ['content' => $texto])]));
  $c = preg_match('/^HTTP\/\S+ (\d{3})/', $http_response_header[0] ?? '', $m) ? (int) $m[1] : 0; $j = json_decode((string) $r, true); return [$c, is_array($j) ? $j : []];
}
function igMotivo(array $j): string {
  $e = $j['error'] ?? []; $n = (int) ($e['code'] ?? 0); $s = (int) ($e['error_subcode'] ?? 0);
  if ($n === 190 || $n === 102) return 'reconectar'; if ($n === 10 || $n === 200 || $n === 3) return 'permissao'; if ($n === 4 || $n === 9 || $n === 17 || $s === 2207042) return 'limite';
  if (in_array($s, [2207003, 2207004, 2207005, 2207009, 2207052, 2207020], true)) return 'imagem'; return 'instagram';
}
/** What the House Mix shows: ready or not, the account, the last posts. The permission is renewed here when it gets old. */
function igEstado(PDO $db, string $pasta, string $id): array {
  igTabelas($db); $app = igApp($pasta); $c = q($db, 'SELECT * FROM ig_contas WHERE estacao=?', [$id])->fetch();
  if ($app && $c && $c['vence'] > time() && time() - $c['renovada'] > 20 * 86400) {
    [$k, $j] = igPedir('GET', 'https://graph.instagram.com/refresh_access_token', ['grant_type' => 'ig_refresh_token', 'access_token' => igAbrir($pasta, $c['permissao'])]);
    if ($k === 200 && !empty($j['access_token'])) { $c['vence'] = time() + (int) ($j['expires_in'] ?? 5184000); q($db, 'UPDATE ig_contas SET permissao=?,vence=?,renovada=? WHERE estacao=?', [igFechar($pasta, $j['access_token']), $c['vence'], time(), $id]); }
  }
  return ['pronto' => (bool) $app, 'conta' => $c ? ['usuario' => $c['usuario'], 'nome' => $c['nome'], 'foto' => $c['foto'], 'desde' => $c['ligada'], 'vencida' => $c['vence'] <= time()] : null,
    'envios' => q($db, 'SELECT id,tipo,legenda,imagem,situacao,link,motivo,quando FROM ig_envios WHERE estacao=? ORDER BY quando DESC LIMIT 20', [$id])->fetchAll()];
}
function igConectar(PDO $db, string $pasta, string $id): array {
  igTabelas($db); $app = igApp($pasta); if (!$app) sair(503, ['erro' => 'instagram_sem_chave']);
  q($db, 'DELETE FROM ig_pedidos WHERE quando<? OR estacao=?', [time() - 1200, $id]); $e = bin2hex(random_bytes(24)); q($db, 'INSERT INTO ig_pedidos VALUES(?,?,?)', [$e, $id, time()]);
  return ['url' => 'https://www.instagram.com/oauth/authorize?' . http_build_query(['client_id' => $app['id'], 'redirect_uri' => IG_VOLTA, 'response_type' => 'code', 'scope' => IG_PEDE, 'state' => $e, 'force_reauth' => 'true'])];
}
/** A photo in the format Instagram takes: JPEG, up to 1440 wide, with a white background, inside the accepted proportions. */
function igImagem(string $bytes, string $tipo, string $destino): string {
  $m = @getimagesizefromstring($bytes); if (!$m || strlen($bytes) > NX_IMAGEM || $m[0] * $m[1] > 40000000 || $m[0] < 320) sair(400, ['erro' => 'imagem_invalida']);
  @ini_set('memory_limit', '512M'); $g = @imagecreatefromstring($bytes); if (!$g) sair(400, ['erro' => 'imagem_invalida']);
  $l = $m[0]; $a = $m[1]; [$min, $max] = $tipo === 'story' ? [9 / 16, 9 / 16] : [4 / 5, 1.91]; $p = $l / $a; $w = $l; $h = $a;
  if ($p < $min) $w = (int) round($a * $min); elseif ($p > $max) $h = (int) round($l / $max);
  $e = min(1, ($tipo === 'story' ? 1080 : 1440) / $w); $W = max(320, (int) round($w * $e)); $H = (int) round($h * $e); $x = imagecreatetruecolor($W, $H); imagefill($x, 0, 0, imagecolorallocate($x, 255, 255, 255));
  imagecopyresampled($x, $g, (int) round(($w - $l) / 2 * $e), (int) round(($h - $a) / 2 * $e), 0, 0, (int) round($l * $e), (int) round($a * $e), $l, $a);
  ob_start(); imagejpeg($x, null, 92); $j = (string) ob_get_clean(); if (!is_dir($destino)) mkdir($destino, 0755, true); $n = hash('sha256', $j) . '-ig.jpg'; if (!is_file("$destino/$n")) file_put_contents("$destino/$n", $j); return NX_PUBLICO . '/imagens/' . $n;
}
/** Publishes once: the same request sent again only answers what happened to the first one. */
function igPublicar(PDO $db, string $pasta, string $id, array $c): array {
  igTabelas($db); $n = (string) ($c['id'] ?? ''); $tipo = ($c['tipo'] ?? '') === 'story' ? 'story' : 'feed'; $legenda = is_string($c['legenda'] ?? null) ? mb_substr(trim(mb_scrub($c['legenda'], 'UTF-8')), 0, 2200) : '';
  if (!uuid($n)) sair(400, ['erro' => 'pedido_invalido']);
  if ($l = q($db, 'SELECT situacao,link,motivo FROM ig_envios WHERE id=? AND estacao=?', [$n, $id])->fetch()) return $l;
  $k = q($db, 'SELECT * FROM ig_contas WHERE estacao=?', [$id])->fetch(); if (!$k || $k['vence'] <= time()) sair(409, ['erro' => 'instagram_desconectado']);
  $url = igImagem((string) base64_decode((string) ($c['imagem'] ?? ''), true), $tipo, __DIR__ . '/imagens'); $p = igAbrir($pasta, $k['permissao']);
  q($db, 'INSERT INTO ig_envios(id,estacao,tipo,legenda,imagem,situacao,quando) VALUES(?,?,?,?,?,?,?)', [$n, $id, $tipo, $legenda, $url, 'enviando', agora()]);
  $fim = function (string $s, string $m = '', string $post = '', string $link = '') use ($db, $n): array { q($db, 'UPDATE ig_envios SET situacao=?,motivo=?,publicacao=?,link=? WHERE id=?', [$s, $m, $post, $link, $n]); return ['situacao' => $s, 'link' => $link, 'motivo' => $m]; };
  $base = 'https://graph.instagram.com/v24.0/'; [$x, $j] = igPedir('POST', $base . $k['conta'] . '/media', ['image_url' => $url, 'access_token' => $p] + ($tipo === 'story' ? ['media_type' => 'STORIES'] : ['caption' => $legenda]));
  if ($x !== 200 || empty($j['id'])) { error_log('nexo-master instagram: preparar ' . $x . ' ' . (int) ($j['error']['code'] ?? 0)); return $fim('falhou', igMotivo($j)); }
  $caixa = (string) $j['id']; for ($v = 0; $v < 12; $v++) { [$x, $j] = igPedir('GET', $base . $caixa, ['fields' => 'status_code', 'access_token' => $p]); $s = $j['status_code'] ?? ''; if ($s === 'FINISHED') break; if ($s === 'ERROR' || $s === 'EXPIRED') return $fim('falhou', 'imagem'); usleep((int) (getenv('NX_PAUSA') ?: 1500000)); }
  [$x, $j] = igPedir('POST', $base . $k['conta'] . '/media_publish', ['creation_id' => $caixa, 'access_token' => $p]);
  // Without an answer nobody knows if it went: it is not sent again by itself.
  if ($x === 0 || $x >= 500) return $fim('conferir'); if ($x !== 200 || empty($j['id'])) { error_log('nexo-master instagram: publicar ' . $x . ' ' . (int) ($j['error']['code'] ?? 0)); return $fim('falhou', igMotivo($j)); }
  $post = (string) $j['id']; [, $j] = igPedir('GET', $base . $post, ['fields' => 'permalink', 'access_token' => $p]); $link = (string) ($j['permalink'] ?? ''); return $fim('publicado', '', $post, str_starts_with($link, 'https://www.instagram.com/') ? $link : '');
}
