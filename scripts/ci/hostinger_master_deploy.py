"""Publish hostinger/nexo-master and the House Mix Online (hostinger/online) only. Nothing is deleted and the rest of the site is not touched.

The routes (.htaccess) are added last, and only after PHP and SQLite answered on the real server.
"""
import io
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.request
from ftplib import error_perm
from hostinger_ftp_target import open_ftp, close_ftp

ROOT = Path("hostinger/nexo-master").resolve()
ONLINE = Path("hostinger/online").resolve()
REMOTE = os.environ["FTP_SERVER_DIR"].rstrip("/") or "."
PUBLIC = os.environ.get("PUBLIC_SITE", "https://housemix.nexobrasil.net")
LONG = re.compile(r"  # nexo-master:inicio.*?# nexo-master:fim\n", re.S)
SHORT = re.compile(r"  # nexo-master:curto.*?&so=1 \[L\]\n\n?", re.S)


def merge_routes(current, ours):
    """The .htaccess that is on the server today, plus our two rules."""
    text = SHORT.sub("", LONG.sub("", current.replace("\r\n", "\n")))
    base, fallback = "  RewriteBase /\n", re.search(r"^  (?:# 3\. Single Page Application[^\n]*\n  )?RewriteRule \^ index\.html \[L\]$", text, re.M)
    if text.count(base) != 1 or not fallback:
        raise RuntimeError("O .htaccess do site mudou: as rotas do Link Bio nao foram colocadas.")
    text = text[:fallback.start()] + SHORT.search(ours).group(0) + text[fallback.start():]
    return text.replace(base, base + LONG.search(ours).group(0), 1)


def get(path):
    request = urllib.request.Request(f"{PUBLIC}/{path}", headers={"Cache-Control": "no-cache", "User-Agent": "nexo-master-deploy"})
    with urllib.request.urlopen(request, timeout=25) as response:
        return response.status, response.read().decode("utf-8", "replace")


def main():
    admin = os.environ.get("ADMIN_HASH", "").strip().lower()
    if not re.fullmatch(r"[0-9a-f]{64}", admin):
        sys.exit("::error::Falta a chave da gestao (admin_hash).")
    ftp = open_ftp()
    try:
        ftp.cwd(REMOTE)
        base = ftp.pwd()

        def store(relative, data, once=False):
            ftp.cwd(base)
            *folders, name = relative.split("/")
            for folder in folders:
                try:
                    ftp.cwd(folder)
                except error_perm:
                    ftp.mkd(folder)
                    ftp.cwd(folder)
            ftp.voidcmd("TYPE I")
            if once:
                # The name carries the content: the same name and size is the same file.
                try:
                    if ftp.size(name) == len(data):
                        return
                except error_perm:
                    pass
            ftp.storbinary(f"STOR {name}", io.BytesIO(data))
            ftp.voidcmd("TYPE I")
            if ftp.size(name) != len(data):
                raise RuntimeError(f"Envio incompleto: {relative}")

        files = sorted(p for p in ROOT.rglob("*") if p.is_file() and not {"dados", "imagens"} & set(p.relative_to(ROOT).parts))
        # The page's assets first, its index last.
        for path in sorted(files, key=lambda p: (p.name == "index.html", str(p))):
            store("nexo-master/" + path.relative_to(ROOT).as_posix(), path.read_bytes())
        store("nexo-master/admin.hash", admin.encode())
        print(f"Enviados {len(files)} arquivos.", flush=True)
        for attempt in range(6):
            try:
                status, body = get(f"nexo-master/index.php?r=saude&t={time.time_ns()}")
                health = json.loads(body)
                if status == 200 and health.get("ok") and health.get("admin"):
                    break
            except Exception as exc:
                body = f"{type(exc).__name__}: {exc}"
            time.sleep(5)
        else:
            sys.exit(f"::error::O PHP da Hostinger nao respondeu. O site continua como estava. {body[:200]}")
        print(f"PHP {health['php']} e banco funcionando.", flush=True)
        for secret in ("nexo-master/admin.hash", "nexo-master/dados/master.sqlite"):
            try:
                get(secret)
            except urllib.error.HTTPError as exc:
                if exc.code in (403, 404):
                    continue
            sys.exit(f"::error::{secret} ficou aberto na internet. As rotas nao foram ligadas.")
        # House Mix Online: the pieces first, the page last. Until it answers, the site's entrance stays as it was.
        if not (ONLINE / "index.html").is_file():
            sys.exit("::error::O House Mix Online nao foi gerado.")
        pieces = sorted((p for p in ONLINE.rglob("*") if p.is_file()), key=lambda p: (p.name == "index.html", str(p)))
        for path in pieces:
            relative = path.relative_to(ONLINE).as_posix()
            store("online/" + relative, path.read_bytes(), once=relative.startswith("assets/"))
        for attempt in range(6):
            try:
                if "House Mix Online" in get(f"online/?t={time.time_ns()}")[1]:
                    break
            except Exception as exc:
                print(f"Conferindo: {type(exc).__name__}", flush=True)
            time.sleep(4)
        else:
            sys.exit("::error::A pagina do House Mix Online nao abriu. A entrada do site continua como estava.")
        print(f"House Mix Online no ar ({len(pieces)} arquivos).", flush=True)
        try:
            get("nexo-master/dados/cloudflare.json")
            sys.exit("::error::A pasta fechada do site ficou aberta na internet.")
        except urllib.error.HTTPError as exc:
            if exc.code not in (403, 404):
                raise
        ftp.cwd(base)
        current = io.BytesIO()
        ftp.retrbinary("RETR .htaccess", current.write)
        before = current.getvalue()
        after = merge_routes(before.decode("utf-8"), Path("public/.htaccess").read_text("utf-8")).encode()
        if after != before:
            store("nexo-master/htaccess-anterior.txt", before)
            store(".htaccess", after)
            time.sleep(3)
            try:
                if any("House Mix Online" not in get(f"{place}?t={time.time_ns()}")[1] for place in ("", "login")) or get(f"nexo-master/index.php?r=saude&t={time.time_ns()}")[0] != 200:
                    raise RuntimeError("resposta diferente")
            except Exception as exc:
                store(".htaccess", before)
                sys.exit(f"::error::O site estranhou as rotas novas e voltou ao que era. {exc}")
        print("Rotas do Link Bio ligadas. Pronto.", flush=True)
    finally:
        close_ftp(ftp)


if __name__ == "__main__":
    main()
