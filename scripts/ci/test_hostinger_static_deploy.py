import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
os.environ.setdefault("FTP_SERVER_DIR", ".")
import hostinger_static_deploy as deploy


class StaticDeployTest(unittest.TestCase):
    def test_html_is_not_published_before_required_assets_are_verified(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "assets").mkdir()
            for file in ("assets/index-new.js", "assets/PlayerHub-new.js", "assets/arbitrary-dependency.js", "assets/theme.css", "index.html", "deploy-info.json", "fonts.txt"):
                (root / file).write_text("fixture", encoding="utf-8")
            events = []
            def upload(files, immutable=False):
                events.extend(("upload", p.name) for p in files)
            def verify(file):
                self.assertNotIn(("upload", "index.html"), events)
                events.append(("verify", file.name))
            with patch.object(deploy, "ROOT", root), patch.object(deploy, "upload_batch", upload), patch.object(deploy, "verify_public", verify):
                deploy.main()
            self.assertLess(events.index(("verify", "PlayerHub-new.js")), events.index(("upload", "index.html")))
            self.assertLess(events.index(("verify", "arbitrary-dependency.js")), events.index(("upload", "index.html")))
            self.assertLess(events.index(("verify", "theme.css")), events.index(("upload", "index.html")))
            self.assertEqual(events[-1], ("upload", "deploy-info.json"))

    def test_missing_module_spa_fallback_is_rejected(self):
        class Response:
            status = 200
            headers = {"Content-Type": "text/html"}
            def __enter__(self): return self
            def __exit__(self, *args): pass
        with patch.object(deploy.urllib.request, "urlopen", return_value=Response()):
            with self.assertRaisesRegex(RuntimeError, "not JavaScript"):
                deploy.verify_public(deploy.ROOT / "assets" / "PlayerHub-new.js")

    def test_failed_asset_validation_never_publishes_entrypoint(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "assets").mkdir()
            (root / "assets" / "PlayerHub-new.js").write_text("fixture", encoding="utf-8")
            uploaded = []
            with patch.object(deploy, "ROOT", root), patch.object(deploy, "upload_batch", lambda files, immutable=False: uploaded.extend(files)), patch.object(deploy, "verify_assets", side_effect=RuntimeError("unavailable")):
                with self.assertRaises(RuntimeError): deploy.main()
            self.assertFalse(any(p.name == "index.html" for p in uploaded))

    def test_public_failure_repairs_only_pending_assets_in_one_batch(self):
        ready = deploy.ROOT / "assets" / "ready.js"
        missing = deploy.ROOT / "assets" / "missing.js"
        calls = []
        repaired = []
        def verify(file):
            calls.append(file)
            if file == missing and not repaired:
                raise RuntimeError("404")
        def repair(files, immutable=False):
            self.assertFalse(immutable)
            repaired.extend(files)
        with patch.object(deploy, "verify_public", verify), patch.object(deploy, "upload_parallel", repair), patch.object(deploy.time, "sleep"):
            deploy.verify_assets([ready, missing])
        self.assertEqual(repaired, [missing])
        self.assertEqual(calls.count(ready), 1)
        self.assertEqual(calls.count(missing), 3)

    def test_persistent_mime_error_never_passes(self):
        file = deploy.ROOT / "assets" / "worker.mjs"
        with patch.object(deploy, "verify_public", side_effect=RuntimeError("text/plain")), patch.object(deploy, "upload_parallel") as repair, patch.object(deploy.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "SPA entry point not published"):
                deploy.verify_assets([file])
        repair.assert_called_once_with([file], immutable=False)

    def test_public_content_must_match_uploaded_file(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            file = root / "module.js"
            file.write_bytes(b"expected")
            class Response:
                status = 200
                headers = {"Content-Type": "application/javascript"}
                def __enter__(self): return self
                def __exit__(self, *args): pass
                def read(self): return b"wrong"
            with patch.object(deploy, "ROOT", root), patch.object(deploy.urllib.request, "urlopen", return_value=Response()):
                with self.assertRaisesRegex(RuntimeError, "content mismatch"):
                    deploy.verify_public(file)


if __name__ == "__main__": unittest.main()
