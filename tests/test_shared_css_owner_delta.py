"""New shared CSS overrides fail; existing historical site debt stays visible."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from verify_shared_css_ownership import (  # noqa: E402
    css_rules, inventory, new_conflicts,
)


class SharedCSSOwnerDeltaTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "assets/css").mkdir(parents=True)
        (self.root / "products").mkdir()
        self.owner = self.root / "assets/css/shared-layout.css"
        self.owner.write_text(".site-header{position:sticky}", encoding="utf-8")
        self.x2 = self.root / "products/x2.html"
        self.x2.write_text(
            '<style id="legacy">@media(max-width:900px){'
            'header.site-header nav.nav.open{position:absolute;top:100%}'
            '}</style>', encoding="utf-8",
        )
        self._git("init", "-q")
        self._git("config", "user.email", "qa@air-admin8.co.jp")
        self._git("config", "user.name", "QA fixture")
        self._git("add", ".")
        self._git("commit", "-qm", "historical baseline")
        self.base = self._git("rev-parse", "HEAD").strip()

    def _git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True)

    def test_historical_inline_override_is_visible_not_new(self):
        found = inventory(self.root)
        self.assertIn("products/x2.html", found)
        self.assertGreater(sum(found["products/x2.html"].values()), 0)
        self.assertEqual(new_conflicts(self.root, self.base), [])

    def test_new_css_file_with_shared_selector_is_blocked(self):
        (self.root / "assets/css/new-product.css").write_text(
            ".site-header .menu { display:none !important; }", encoding="utf-8",
        )
        got = new_conflicts(self.root, self.base)
        self.assertEqual(len(got), 1)
        self.assertIn("new-product.css", got[0])

    def test_changed_historical_inline_rule_is_blocked(self):
        self.x2.write_text(
            '<style>@media(max-width:900px){'
            'header.site-header nav.nav.open{position:fixed;top:60px}'
            '}</style>', encoding="utf-8",
        )
        got = new_conflicts(self.root, self.base)
        self.assertEqual(len(got), 1)
        self.assertIn("products/x2.html", got[0])

    def test_new_html_inline_rule_is_blocked(self):
        (self.root / "products/new.html").write_text(
            "<style>.footer .footer-grid{width:100vw!important}</style>",
            encoding="utf-8",
        )
        got = new_conflicts(self.root, self.base)
        self.assertEqual(len(got), 1)
        self.assertIn("products/new.html", got[0])

    def test_new_css_in_footer_include_is_blocked(self):
        (self.root / "includes").mkdir()
        (self.root / "includes/site-footer.html").write_text(
            '<footer><style>.footer .footer-grid{margin-left:30px!important}'
            '</style></footer>', encoding="utf-8",
        )
        got = new_conflicts(self.root, self.base)
        self.assertEqual(len(got), 1)
        self.assertIn("includes/site-footer.html", got[0])

    def test_canonical_owner_changes_are_allowed(self):
        self.owner.write_text(
            ".site-header{position:sticky}.footer{padding:40px}",
            encoding="utf-8",
        )
        self.assertEqual(new_conflicts(self.root, self.base), [])

    def test_unrelated_style_and_print_only_rule_do_not_block(self):
        (self.root / "assets/css/more.css").write_text(
            "@media print{.site-header{display:none}} body{color:black}",
            encoding="utf-8",
        )
        self.assertEqual(new_conflicts(self.root, self.base), [])

    def test_whitespace_only_legacy_reformat_does_not_block(self):
        self.x2.write_text(
            '<style>@media (max-width:900px) {'
            ' header.site-header  nav.nav.open { position: absolute ; top: 100% ; }'
            '}</style>', encoding="utf-8",
        )
        self.assertEqual(new_conflicts(self.root, self.base), [])

    def test_invalid_or_unavailable_base_fails_closed(self):
        with self.assertRaises(ValueError):
            new_conflicts(self.root, "main")
        with self.assertRaises(ValueError):
            new_conflicts(self.root, "a" * 40)

    def test_nested_selectors_are_audited(self):
        rules = css_rules(
            "@media(max-width:900px){header.site-header nav.nav.open"
            "{position:absolute}}"
        )
        self.assertEqual(len(rules), 1)
        self.assertIn("nav.nav.open", rules[0][1])


class GeneratedStylesheetGateTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        scripts = self.root / "scripts"
        scripts.mkdir()
        self.gate = scripts / "verify_asset_fingerprints.py"
        self.gate.write_bytes((ROOT / "scripts" / self.gate.name).read_bytes())
        # Reproduce the same per-page asset map as the production verifier.
        helper = ROOT / "scripts" / "apply_site_assets.py"
        (scripts / helper.name).write_bytes(helper.read_bytes())
        self.site = self.root / "_site"
        self.refs = {}
        for asset in (
            "assets/css/main-site-experience.css",
            "assets/css/shared-layout.css",
            "assets/js/main-site-experience.js",
        ):
            p = self.site / asset
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(asset, encoding="utf-8")
            version = hashlib.sha256(p.read_bytes()).hexdigest()[:12]
            self.refs[asset] = f"../{asset}?v={version}"
        self.page = self.site / "products/new-sku.html"
        self.page.parent.mkdir()
        self.shared = self.refs["assets/css/shared-layout.css"]

    def run_gate(self, candidate, body=""):
        main = self.refs["assets/css/main-site-experience.css"]
        runtime = self.refs["assets/js/main-site-experience.js"]
        self.page.write_text(
            f'<html><head><link rel="stylesheet" href="{main}">{candidate}'
            f'</head><body>{body}<script src="{runtime}" defer></script></body></html>',
            encoding="utf-8",
        )
        return subprocess.run([sys.executable, str(self.gate)], capture_output=True, text=True)

    def test_r3_top_rejects_missing_css_or_stale_hikari_and_recovers(self):
        from apply_site_assets import PAGE_ASSETS
        tags = []
        for asset in (*self.refs, *PAGE_ASSETS["index.html"]):
            path = self.site / asset
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(asset, encoding="utf-8")
            version = hashlib.sha256(path.read_bytes()).hexdigest()[:12]
            ref = f"{asset}?v={version}"
            tags.append(f'<link rel="stylesheet" href="{ref}">' if asset.endswith(".css")
                        else f'<script src="{ref}" defer></script>')

        def verify(markup):
            (self.site / "index.html").write_text(
                "<html><head>" + markup + "</head><body></body></html>", encoding="utf-8")
            return subprocess.run([sys.executable, str(self.gate)], capture_output=True, text=True)

        valid = "".join(tags)
        self.assertEqual(verify(valid).returncode, 0)
        for asset in ("home-hero.css", "product-cards-v2.css", "hikari-v2.css", "hikari-top.js"):
            tag = next(t for t in tags if asset in t)
            invalid = valid.replace(tag, "") if asset.endswith(".css") else valid.replace(tag, tag.replace("?v=", "?v=old"))
            rejected = verify(invalid)
            self.assertEqual(rejected.returncode, 1)
            self.assertIn(asset, rejected.stdout)
        self.assertEqual(verify(valid).returncode, 0)

    def test_complete_reference_passes_and_regains_pass_after_negative(self):
        good = f'<link rel="stylesheet" href="{self.shared}">'
        self.assertEqual(self.run_gate(good).returncode, 0)
        failed = self.run_gate("")
        self.assertEqual(failed.returncode, 1, failed.stdout + failed.stderr)
        self.assertIn("products/new-sku.html", failed.stdout.replace("\\", "/"))
        self.assertIn("expected exactly one active stylesheet", failed.stdout)
        self.assertEqual(self.run_gate(good).returncode, 0)

    def test_fingerprint_in_nonapplying_markup_is_not_a_stylesheet(self):
        good = f'<link rel="stylesheet" href="{self.shared}">'
        cases = {
            "preload": f'<link rel="preload" as="style" href="{self.shared}">',
            "comment": f'<!-- {good} -->',
            "template": f'<template>{good}</template>',
            "noscript": f'<noscript>{good}</noscript>',
            "wrong-path": good.replace("../assets/", "assets/"),
            "disabled": good.replace("<link ", "<link disabled "),
            "print-only": good.replace("<link ", '<link media="print" '),
            "wrong-type": good.replace("<link ", '<link type="text/plain" '),
            "duplicate": good + good,
        }
        for name, markup in cases.items():
            with self.subTest(name=name):
                result = self.run_gate(markup)
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertIn("expected exactly one active stylesheet", result.stdout)
                self.assertIn("shared-layout.css", result.stdout)

    def test_stale_or_unversioned_duplicate_is_blocked_even_with_correct_hash(self):
        good = f'<link rel="stylesheet" href="{self.shared}">'
        stale = self.shared.split("?")[0]
        cases = [
            (f'<link rel="stylesheet" href="{stale}">', ""),
            (f'<link rel="stylesheet" href="{stale}?v=stale">', ""),
            ("", '<link rel="stylesheet" href="/assets/css/shared-layout.css?v=stale">'),
        ]
        for head, body in cases:
            with self.subTest(head=head, body=body):
                result = self.run_gate(good + head, body)
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertIn("2 references to its path", result.stdout)
        self.assertEqual(self.run_gate(good).returncode, 0)

    def test_base_href_cannot_redirect_a_canonical_relative_stylesheet(self):
        good = f'<link rel="stylesheet" type="text/css" href="{self.shared}">'
        result = self.run_gate('<base href="/different/path/">' + good)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("base href is not allowed", result.stdout)
        self.assertEqual(self.run_gate('<base target="_self">' + good).returncode, 0)


if __name__ == "__main__":
    unittest.main()
