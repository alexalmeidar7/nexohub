<?php
// Where Instagram brings the person back after "Permitir". It only finishes a request that a station made minutes before.
declare(strict_types=1);
define('NX_SO_FUNCOES', true); require __DIR__ . '/index.php'; require_once __DIR__ . '/instagram-lib.php';
function igPagina(string $titulo, string $texto, bool $certo): never {
  http_response_code($certo ? 200 : 400); header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store'); header('Referrer-Policy: no-referrer'); header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
  $t = htmlspecialchars($titulo, ENT_QUOTES, 'UTF-8'); $x = htmlspecialchars($texto, ENT_QUOTES, 'UTF-8'); $cor = $certo ? '#0055ff' : '#b3261e';
  echo "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>$t</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0f1e;font-family:system-ui,sans-serif;color:#12203c}main{background:#fff;border-radius:20px;padding:36px;max-width:420px;margin:20px}h1{margin:0 0 10px;font-size:24px;line-height:1.2;color:$cor}p{margin:0;font-size:16px;line-height:1.5}</style><main><h1>$t</h1><p>$x</p></main></html>"; exit;
}
$pasta = getenv('NX_DADOS') ?: __DIR__ . '/dados';
try {
  $db = banco($pasta); igTabelas($db); $app = igApp($pasta); $estado = (string) ($_GET['state'] ?? ''); $codigo = (string) ($_GET['code'] ?? '');
  $p = preg_match('/^[a-f0-9]{48}$/', $estado) ? q($db, 'SELECT estacao FROM ig_pedidos WHERE estado=? AND quando>?', [$estado, time() - 1200])->fetch() : false;
  if (!$p || !$app) igPagina('Este pedido venceu', 'Volte ao House Mix e clique em Conectar Instagram de novo.', false);
  q($db, 'DELETE FROM ig_pedidos WHERE estado=?', [$estado]);
  if ($codigo === '') igPagina('Conta não conectada', 'A permissão não foi dada. Para tentar de novo, volte ao House Mix e clique em Conectar Instagram.', false);
  [$c, $j] = igPedir('POST', 'https://api.instagram.com/oauth/access_token', ['client_id' => $app['id'], 'client_secret' => $app['segredo'], 'grant_type' => 'authorization_code', 'redirect_uri' => IG_VOLTA, 'code' => $codigo]);
  $curta = $j['access_token'] ?? $j['data'][0]['access_token'] ?? null; $deu = $j['permissions'] ?? $j['data'][0]['permissions'] ?? ''; $deu = is_array($deu) ? $deu : explode(',', (string) $deu);
  if (!is_string($curta)) { error_log('nexo-master instagram: codigo ' . $c); igPagina('O Instagram não confirmou', 'Volte ao House Mix e tente de novo.', false); }
  if (!in_array('instagram_business_content_publish', $deu, true)) igPagina('Faltou uma permissão', 'Para publicar, deixe ligadas todas as permissões na tela do Instagram. Volte ao House Mix e tente de novo.', false);
  [$c, $j] = igPedir('GET', 'https://graph.instagram.com/access_token', ['grant_type' => 'ig_exchange_token', 'client_secret' => $app['segredo'], 'access_token' => $curta]); $longa = $j['access_token'] ?? null; $dura = (int) ($j['expires_in'] ?? 5184000);
  if (!is_string($longa)) { error_log('nexo-master instagram: troca ' . $c); igPagina('O Instagram não confirmou', 'Volte ao House Mix e tente de novo.', false); }
  [$c, $j] = igPedir('GET', 'https://graph.instagram.com/v24.0/me', ['fields' => 'user_id,username,name,profile_picture_url', 'access_token' => $longa]); $eu = $j['data'][0] ?? $j; $conta = (string) ($eu['user_id'] ?? '');
  if (!preg_match('/^\d{5,30}$/', $conta) || empty($eu['username'])) { error_log('nexo-master instagram: conta ' . $c); igPagina('Conta não reconhecida', 'O Instagram precisa ser de uma conta comercial ou de criador de conteúdo.', false); }
  $foto = (string) ($eu['profile_picture_url'] ?? ''); q($db, 'INSERT INTO ig_contas VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(estacao) DO UPDATE SET conta=excluded.conta,usuario=excluded.usuario,nome=excluded.nome,foto=excluded.foto,permissao=excluded.permissao,vence=excluded.vence,renovada=excluded.renovada,ligada=excluded.ligada',
    [$p['estacao'], $conta, texto($eu['username'], 60), texto($eu['name'] ?? '', 120), str_starts_with($foto, 'https://') ? substr($foto, 0, 1500) : '', igFechar($pasta, $longa), time() + $dura, time(), agora()]);
  igPagina('Instagram conectado', '@' . texto($eu['username'], 60) . ' já está ligado à rádio. Pode fechar esta página e voltar ao House Mix.', true);
} catch (Throwable $e) { error_log('nexo-master instagram: ' . $e->getMessage()); igPagina('Não deu certo agora', 'Volte ao House Mix e tente de novo em alguns minutos.', false); }
