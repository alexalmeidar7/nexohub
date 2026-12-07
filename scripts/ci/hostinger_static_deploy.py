"""Publish static assets before the SPA entry point; preserve previous releases.

No remote deletion. Immutable hashed assets with a matching size are reused.
Each worker owns its FTP connection, with bounded retries and progress output.
"""
import concurrent.futures
import hashlib
import urllib.parse
import urllib.error
import os
from pathlib import Path
import time
import urllib.request
from ftplib import error_perm
from hostinger_ftp_target import open_ftp, close_ftp


ROOT = Path("dist").resolve()
REMOTE = os.environ["FTP_SERVER_DIR"].rstrip("/") or "."
PUBLIC = "https://housemix.nexobrasil.net"


def upload_batch(files, immutable=False):
    pending = list(files)
    for attempt in range(2):
        ftp = None
        try:
            ftp = open_ftp()
            ftp.cwd(REMOTE)
            base = ftp.pwd()
            current = None
            for local in list(pending):
                rel = local.relative_to(ROOT)
                folder = rel.parent.as_posix()
                if folder != current:
                    ftp.cwd(base)
                    for part in rel.parent.parts:
                        try:
                            ftp.cwd(part)
                        except error_perm:
                            ftp.mkd(part)
                            ftp.cwd(part)
                    current = folder
                ftp.voidcmd("TYPE I")
                size = local.stat().st_size
                try:
                    existing = ftp.size(local.name)
                except error_perm:
                    existing = None
                if not immutable or existing != size:
                    with local.open("rb") as handle:
                        ftp.storbinary(f"STOR {local.name}", handle, blocksize=256 * 1024)
                    if ftp.size(local.name) != size:
                        raise RuntimeError(f"Incomplete upload: {rel}")
                    print(f"Uploaded {rel} ({size} bytes)", flush=True)
                pending.remove(local)
            return
        except Exception as exc:
            print(f"Transfer attempt {attempt + 1}: {type(exc).__name__}; {len(pending)} files remaining", flush=True)
            if attempt == 1:
                raise
            time.sleep(2)
        finally:
            if ftp:
                close_ftp(ftp)


def verify_public(local, cache_bust=False):
    rel = local.relative_to(ROOT).as_posix()
    url = f"{PUBLIC}/{urllib.parse.quote(rel)}"
    if cache_bust:
        url += f"?deploy-check={time.time_ns()}"
    request = urllib.request.Request(
        url,
        headers={"Cache-Control": "no-cache, max-age=0", "Pragma": "no-cache", "Accept-Encoding": "identity"},
        method="GET",
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        mime = response.headers.get("Content-Type", "").lower()
        if response.status != 200 or (local.suffix in (".js", ".mjs") and not any(t in mime for t in ("javascript", "ecmascript"))):
            raise RuntimeError(f"Public module is not JavaScript: {rel} ({mime})")
        if hashlib.sha256(response.read()).digest() != hashlib.sha256(local.read_bytes()).digest():
            raise RuntimeError(f"Public asset content mismatch: {rel}")
    if not cache_bust:
        print(f"Public asset OK: {rel}", flush=True)


def public_failures(files):
    """Probe all canonical URLs first. Do not open an FTP session for each 404."""
    def check(local):
        try:
            verify_public(local)
            return None
        except (RuntimeError, OSError, urllib.error.URLError) as exc:
            print(f"Public asset needs repair: {local.relative_to(ROOT)}: {exc}", flush=True)
            return local
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        return [p for p in pool.map(check, files) if p is not None]


def transfer_assets(files, immutable):
    # Reuse at most three FTP sessions for the entire batch.
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(upload_batch, files[i::3], immutable)
                   for i in range(min(3, len(files)))]
        for future in concurrent.futures.as_completed(futures):
            future.result()


def verify_and_repair(files):
    missing = public_failures(files)
    if not missing:
        return
    # FTP SIZE alone cannot prove that Hostinger serves a file publicly.
    # Repair the entire set using persistent FTP sessions, not hundreds of logins.
    print(f"Repairing {len(missing)} public assets in batches", flush=True)
    transfer_assets(missing, False)
    for delay in (2, 5, 10, 20, 30):
        time.sleep(delay)
        missing = public_failures(missing)
        if not missing:
            return
    raise RuntimeError(
        "Public assets unavailable; SPA entry point not published: "
        + ", ".join(str(p.relative_to(ROOT)) for p in missing[:15])
        + f" (total: {len(missing)})"
    )


def main():
    assets = sorted((ROOT / "assets").rglob("*"))
    assets = [p for p in assets if p.is_file()]
    transfer_assets(assets, True)
    # Fonts/images/rewrites are ready before the new HTML is made visible.
    extras = [p for p in ROOT.rglob("*") if p.is_file() and (ROOT / "assets") not in p.parents and p.name not in ("index.html", "deploy-info.json")]
    upload_batch(sorted(extras))
    critical = [p for p in assets if p.suffix in (".js", ".mjs", ".css", ".wasm")]
    verify_and_repair(critical)
    upload_batch([ROOT / "index.html"])
    upload_batch([ROOT / "deploy-info.json"])
    print("SPA entry point published after asset validation.", flush=True)


if __name__ == "__main__":
    main()
