"""P1: all 13 pages share build-time Header/Footer and exact data contracts."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import build_site as build
import hp_design_contract as gov


class P1CoreDesignContract(unittest.TestCase):
    def test_build_rejects_design_drift_before_reading_pages(self):
        with patch.object(gov, "validate_design_master", side_effect=ValueError("MASTER drift")) as check, \
                patch.object(build, "iter_source_files") as scan, patch("builtins.print"):
            self.assertEqual(build.main(), 1)
            check.assert_called_once()
            scan.assert_not_called()

    def test_spacing_binding_preserves_non_spacing_and_is_repeatable(self):
        scale = {"8": {}, "16": {}}
        css = '/* gap:8px; */ .x{margin:-8px 16px;padding:8px 0;gap:8px;font-size:16px;content:"gap:8px"}'
        bound = build.bind_spacing(css, scale)
        self.assertEqual(bound.count('var(--aa8-space-'), 3)
        self.assertEqual(build.bind_spacing(bound, scale), bound)
        self.assertIn('margin:-8px var(--aa8-space-16, 16px)', bound)
        self.assertIn('font-size:16px;content:"gap:8px"', bound)
        sample = '<style>.x{gap:8px}</style><b style="padding:16px"></b><script>"gap:8px"</script>'
        self.assertEqual(build.bind_inline_spacing(sample, scale).count("var(--aa8-space-"), 2)

    def test_spacing_shorthands_with_nested_fallbacks_and_division(self):
        scale = {"12": {}, "24": {}, "32": {}}
        inset = "var(--inset, var(--legacy, max(12px, 24px)))"
        fluid = "max(42px,calc((100vw - 1280px)/2))"
        css = f".a{{padding:23px {inset} 12px}}.b{{padding:32px 24px 32px {fluid}!important}}"
        bound = build.bind_spacing(css, scale)
        self.assertEqual(bound.count("var(--aa8-space-"), 4)
        self.assertIn(f"{inset} var(--aa8-space-12, 12px)", bound)
        self.assertIn(f"{fluid}!important", bound)
        self.assertEqual(build.bind_spacing(bound, scale), bound)
        comment = ".a{gap:/* 12px */ 24px}"
        self.assertEqual(build.bind_spacing(comment, scale), comment)

    def test_resource_cards_fail_closed_and_keep_keywords(self):
        catalog = build.prerender_resources
        row = {"id": "sample", "distribution": "public-link", "version": "v2.1",
               "keywords": ["hardware"], "url": "https://github.com/unitreerobotics/unitree_ros2"}
        markup = '<div data-resource-list></div>'
        result, count = catalog.process_html(markup, [row])
        self.assertEqual(count, 1)
        self.assertIn("v2.1", result)
        self.assertIn('data-resource-keywords="hardware"', result)
        self.assertEqual(catalog.process_html(result, [row]), (result, 0))
        for changes in ({"distribution": "internal"}, {"distribution": None}, {"url": None},
                        {"url": "https://example.org/file.pdf"}, {"url": "https://github.com/unitreerobotics/demo/raw/main/file.pdf"}):
            item = dict(row, attachment="unpublished.pdf", **changes)
            published = catalog.public_item(item)
            self.assertIsNone(published["url"])
            self.assertNotIn("attachment", published)
            card = catalog.render_card(item)
            self.assertIn("公開資料なし", card)
            self.assertNotIn("href=", card)

    def test_master_rejects_stale_references_and_token_drift(self):
        trace = "docs/governance/hp-design-code-trace-v1.json"
        family = "data/hp-page-family-contract-v1.json"
        spec = "ops/brand-preview/corporate-product-visual-v33.json"
        tokens = "ops/brand-preview/figma-product-v33-tokens.json"
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for path in (trace, family, spec, tokens):
                (root / path).parent.mkdir(exist_ok=True, parents=True)
                (root / path).write_bytes((ROOT / path).read_bytes())
            gov.validate_design_master(root)
            for path, old, new in (
                (family, "MASTER", "V3.2"),
                (trace, "uo56l51NgUqit4976LV6P2", "other"),
                (trace, "523:1433", "523:1446"),
                (spec, "174:2", "175:2"),
                (tokens, "#0069B5", "#000000"),
                (tokens, "235:2", "0:0"),
                (tokens, "var(--aa8-space-8)", "var(--aa8-space-4)"),
            ):
                with self.subTest(path=path, old=old):
                    source = (ROOT / path).read_text("utf-8")
                    (root / path).write_text(source.replace(old, new, 1), encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, "MASTER"):
                        gov.load_contract(root)
                    (root / path).write_bytes((ROOT / path).read_bytes())

    def test_four_contracts_and_real_legacy_baselines(self):
        out = gov.validate_catalog()
        self.assertEqual(out["products"], 13)
        self.assertEqual(len(out["contracts"]), 4)
        self.assertEqual(out["realBaselines"]["biped"], "unitree-h2-plus")
        self.assertEqual(out["realBaselines"]["quadruped"], "unitree-go2-edu")
        self.assertIsNone(out["realBaselines"]["biped_accessory"])
        self.assertIsNone(out["realBaselines"]["quadruped_accessory"])

    def test_missing_accessory_manufacturer_compatibility_is_hold(self):
        fake = {"officialSource": "https://maker.example/products", "sourceVerified": True,
                "mounting": "?", "interface": "USB", "safety": "TBD",
                "warranty": "TBD", "revision": "R1", "releaseReady": False}
        with self.assertRaisesRegex(ValueError, "hostModelIds"):
            gov.validate_new_candidate("biped_accessory", fake)
        fake["hostModelIds"] = ["unknown"]
        # Still cannot satisfy all verified fields just by inventing a host.
        fake.pop("sourceVerified")
        with self.assertRaisesRegex(ValueError, "manufacturer evidence"):
            gov.validate_new_candidate("biped_accessory", fake)

    def test_same_shared_header_change_propagates_across_all_13_generated_pages(self):
        source = (ROOT / "includes/site-header.html").read_text("utf-8")
        self.assertIn('data-shared-layout="header"', source)
        token = "AA8_GOV_HEADER_SENTINEL_20261114"
        with TemporaryDirectory() as tmp:
            changed_header = Path(tmp) / "site-header.html"
            changed_header.write_text(source.replace(
                'data-shared-layout="header"',
                f'data-shared-layout="header" data-governance-probe="{token}"', 1),
                encoding="utf-8")
            catalog = json.loads((ROOT / "data/products.json").read_text("utf-8"))
            with patch.object(build, "HEADER_SOURCE", changed_header):
                for p in catalog["products"]:
                    with self.subTest(product=p["id"]):
                        src = Path(p["detailPage"])
                        output = build.build_html(
                            (ROOT / src).read_text("utf-8"), src)
                        self.assertEqual(output.count(token), 1)
                        self.assertEqual(output.count('<footer class="footer" data-shared-layout="footer">'), 1)
        # Source files are not overwritten by this test.
        self.assertNotIn(token, (ROOT / "includes/site-header.html").read_text("utf-8"))

    def test_product_cta_is_configured_not_generic_false_sales_claim(self):
        data = json.loads((ROOT / "data/products.json").read_text("utf-8"))
        for p in data["products"]:
            with self.subTest(product=p["id"]):
                source = (ROOT / p["detailPage"]).read_text("utf-8")
                self.assertIn("contact.html", source, p["id"])
                self.assertIn("data-aa8-product-standard", source, p["id"])


if __name__ == "__main__":
    unittest.main()
