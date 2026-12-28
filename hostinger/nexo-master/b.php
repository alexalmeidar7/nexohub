<?php
// Public Link Bio page. A short address that is not a published page goes to the House Mix site, as before.
declare(strict_types=1);
$slug = strtolower((string) ($_GET['slug'] ?? '')); $so = isset($_GET['so']);
$arquivo = (getenv('NX_DADOS') ?: __DIR__ . '/dados') . '/master.sqlite'; $l = false;
if (preg_match('/^[a-z0-9][a-z0-9-]{2,39}$/', $slug) && is_file($arquivo)) {
  try { $db = new PDO('sqlite:' . $arquivo, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5]); $s = $db->prepare('SELECT config FROM linkbio WHERE slug=? AND publicado=1'); $s->execute([$slug]); $l = $s->fetchColumn(); } catch (Throwable $e) { error_log('nexo-master b: ' . $e->getMessage()); }
}
header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-cache');
if (!$l && $so && is_file(__DIR__ . '/../index.html')) { readfile(__DIR__ . '/../index.html'); exit; }
$html = (string) file_get_contents(__DIR__ . '/pagina/index.html');
if ($l) { $nome = htmlspecialchars((string) (json_decode($l, true)['station_name'] ?? 'Rádio'), ENT_QUOTES, 'UTF-8'); $html = str_replace('<title>Links oficiais</title>', "<title>$nome | Links oficiais</title><meta property=\"og:title\" content=\"$nome | Links oficiais\">", $html); }
else http_response_code(404);
echo $html;
