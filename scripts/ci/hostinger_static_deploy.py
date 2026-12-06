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


def upload_parallel(files, immutable=False):
    files = list(files)
    if not files:
        return
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(upload_batch, files[i::3], immutable) for i in range(min(3, len(files)))]
        # When fewer than three files exist, the same stride is still correct.
        for future in concurrent.futures.as_completed(futures):
            future.result()


def verify_assets(files, budget_seconds=300):
    """Verify every canonical URL, repairing failed files in one batch.

    Do not sleep/reconnect independently for hundreds of assets. A shared
    retry round lets the web server settle while successful assets stay done.
    Stop without publishing HTML if any file cannot be verified.
    """
    pending = list(files)
    deadline = time.monotonic() + budget_seconds
    delays = (0, 3, 10, 20, 30)
    for attempt, delay in enumerate(delays, start=1):
        if not pending:
            return
        if time.monotonic() + delay >= deadline:
            break
        if delay:
            time.sleep(delay)

        def check(local):
            if time.monotonic() >= deadline:
                return local, "validation budget exceeded"
            try:
                verify_public(local)
                return local, None
            except (RuntimeError, OSError, urllib.error.URLError) as exc:
                return local, str(exc)

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            failures = [(local, err) for local, err in pool.map(check, pending) if err is not None]
        pending = [local for local, _ in failures]
        print(f"Public validation round {attempt}/{len(delays)}: {len(pending)} files pending", flush=True)
        for local, error in failures[:12]:
            print(f"Pending {local.relative_to(ROOT)}: {error}", flush=True)
        if not pending:
            return
        # Once, after a complete initial pass and shared propagation delay,
        # repair only the unresolved files using existing FTPS batch workers.
        if attempt == 2 and time.monotonic() < deadline:
            print(f"Re-uploading {len(pending)} unresolved assets in one batch", flush=True)
            upload_parallel(pending, immutable=False)
    if pending:
        examples = ", ".join(str(p.relative_to(ROOT)) for p in pending[:12])
        raise RuntimeError(f"{len(pending)} public assets unavailable: {examples}; SPA entry point not published")


def main():
    assets = sorted((ROOT / "assets").rglob("*"))
    assets = [p for p in assets if p.is_file()]
    # Publish MIME and negative-cache rules before the asset URLs are probed.
    rules = ROOT / ".htaccess"
    if rules.is_file():
        upload_batch([rules])
    upload_parallel(assets, immutable=True)
    # Fonts/images/rewrites are ready before the new HTML is made visible.
    extras = [p for p in ROOT.rglob("*") if p.is_file() and (ROOT / "assets") not in p.parents and p.name not in ("index.html", "deploy-info.json") and p != rules]
    upload_batch(sorted(extras))
    critical = [p for p in assets if p.suffix in (".js", ".mjs", ".css", ".wasm")]
    verify_assets(critical)
    upload_batch([ROOT / "index.html"])
    upload_batch([ROOT / "deploy-info.json"])
    print("SPA entry point published after asset validation.", flush=True)


if __name__ == "__main__":
    main()
