"""Shared-drive-ready management modules are version pinned and testable."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs/governance"


class PolicyV1(unittest.TestCase):
    def test_hikari_timeout_regression_replays_in_isolation(self):
        """Exercise the checked-in client, with a bad timeout injected into a copy only."""
        import hashlib
        import subprocess
        import tempfile

        path = ROOT / "assets/js/hikari-top.js"
        original = path.read_bytes()
        expected = b"AbortSignal.timeout(28000)"
        fault = b"AbortSignal.timeout(16000)"
        self.assertEqual(original.count(expected), 1)
        self.assertNotIn(fault, original)
        digest = hashlib.sha256(original).digest()

        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / path.name
            def check():
                payload = copy.read_bytes()
                return (payload.count(expected) == 1
                        and hashlib.sha256(payload).digest() == digest)

            def replay():
                payload = copy.read_bytes()
                if payload.count(fault) != 1:
                    return False
                candidate = payload.replace(fault, expected, 1)
                if hashlib.sha256(candidate).digest() != digest:
                    return False
                copy.write_bytes(candidate)
                subprocess.run(["node", "--check", str(copy)], check=True, timeout=20)
                return check()

            copy.write_bytes(original.replace(expected, fault))
            self.assertFalse(check())
            self.assertTrue(replay())
            self.assertEqual(copy.read_bytes(), original)
            # Never accept an unrelated edit along with the known repair.
            mixed = original.replace(expected, fault) + b"\n// unrelated drift\n"
            copy.write_bytes(mixed)
            self.assertFalse(replay())
            self.assertEqual(copy.read_bytes(), mixed)
        self.assertEqual(path.read_bytes(), original)

    def test_reusable_policy_modules_present(self):
        files = ("README.md", "00_CORE_CHANGE_CONTROL_V1.md",
                 "01_HP_ADAPTER_V1.md", "02_CHANGE_REQUEST_TEMPLATE.md",
                 "03_MEASUREMENT_BASELINE.md", "CHANGELOG.md")
        for name in files:
            with self.subTest(name=name):
                p = DOCS / name
                self.assertTrue(p.is_file())
                self.assertGreater(p.stat().st_size, 100)
        contents = (DOCS / "README.md").read_text("utf-8")
        self.assertIn("AA8-HP-GOV-v1.1", contents)

    def test_existing_canonical_owner_not_replaced(self):
        files = ("includes/site-header.html", "includes/site-footer.html",
                 "assets/css/shared-layout.css", "data/products.json",
                 ".github/workflows/pages.yml")
        for name in files:
            self.assertTrue((ROOT / name).is_file(), name)
        policy = (DOCS / "00_CORE_CHANGE_CONTROL_V1.md").read_text("utf-8")
        for condition in ("HOLD", "max 3", "rollback", "CEO", "regression"):
            self.assertIn(condition.lower(), policy.lower())

    def test_change_request_has_required_governance_fields(self):
        template = (ROOT / ".github/ISSUE_TEMPLATE/hp-factory-governance.yml"
                    ).read_text("utf-8")
        for key in ("id: priority", "id: evidence", "id: impact",
                    "id: constraints", "id: qa", "id: closeout"):
            self.assertIn(key, template)
        self.assertEqual(template.count("required: true"), 6)
        self.assertNotIn("workflow_dispatch", template)
        self.assertNotIn("pages.yml", template)
        security=(DOCS/"01_HP_ADAPTER_V1.md").read_text("utf-8")
        self.assertIn("data/hp-page-family-contract-v1.json",security)
        self.assertIn("public _site/",security)


    def test_a2_technical_fact_pass_is_not_human_approval(self):
        import json
        folder = ROOT / "tests/fixtures/a2-factory"
        maker = json.loads((folder / "maker-live-contract.json").read_text("utf-8"))
        rows = [r for g in maker["categories"] for r in g["rows"]]
        self.assertEqual(len(rows), 37)
        self.assertTrue(all(r["review_status"] == "TRANSLATION_REVIEW_PENDING"
                            for r in rows))
        result = json.loads((folder / "independent-technical-fact-review-74.json").read_text("utf-8"))
        self.assertEqual(result["status"], "TECH_SEMANTIC_QA_PASS")
        self.assertEqual(result["cells_checked"], 74)
        self.assertEqual(result["independent_human_review"], "NOT_ATTESTED")
        self.assertEqual(result["production_release"], "HOLD")

    def test_product_pr_template_requires_business_data_qa_and_scope(self):
        template = (ROOT / ".github/PULL_REQUEST_TEMPLATE.md").read_text("utf-8")
        for required in (
            "产品PR定义", "共通Factory", "厂家数据双层签核",
            "逐项视觉对照", "MAKER_HUMAN_FACT_SIGNOFF", "LEAD_CRM_E2E"
        ):
            with self.subTest(required=required):
                self.assertIn(required, template)
        governance = (DOCS / "01_HP_ADAPTER_V1.md").read_text("utf-8")
        self.assertIn("GLOBAL_FACTORY", governance)
        self.assertIn("TRANSLATION_REVIEW_PENDING", governance)
        self.assertIn("80 points", governance)

    def test_a2_15_redline_evidence_never_auto_approves(self):
        import json
        import struct
        import zlib
        import sys
        import tempfile
        sys.path.insert(0, str(ROOT / "scripts"))
        from hp_governance_quality_gate import (
            A2_REDLINE_SHOTS, A2_VISUAL_VIEWPORTS, a2_visual_evidence,
        )
        self.assertEqual(len(A2_REDLINE_SHOTS), 15)
        with tempfile.TemporaryDirectory() as tmp:
            images = Path(tmp) / "images"
            images.mkdir()
            output = Path(tmp) / "result.json"
            with self.assertRaisesRegex(ValueError, "screenshot missing"):
                a2_visual_evidence("a"*40, images, output)
            def png(view, height, seed=b""):
                def chunk(kind, data):
                    return (struct.pack(">I", len(data)) + kind + data
                            + struct.pack(">I", zlib.crc32(kind+data)&0xffffffff))
                ihdr = struct.pack(">IIBBBBB", view, height, 8, 2, 0, 0, 0)
                pixel = (b"\0" + b"\0"*(view*3)) * height
                return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
                        + chunk(b"tEXt", b"QA-evidence"+seed+b"x"*1200)
                        + chunk(b"IDAT", zlib.compress(pixel))
                        + chunk(b"IEND", b""))
            for stem in set(A2_REDLINE_SHOTS.values()):
                for v in A2_VISUAL_VIEWPORTS:
                    (images / f"{stem}-{v}.png").write_bytes(png(v,350,stem.encode()))
            with self.assertRaisesRegex(ValueError, "screenshot missing"):
                a2_visual_evidence("a"*40, images, output)
            for v in (390, 360):
                (images / f"a2-sp-cta-after-anchor-{v}.png").write_bytes(
                    png(v,500))
            result = a2_visual_evidence("a"*40, images, output)
            self.assertEqual(result["visual_approval"], "HOLD")
            self.assertEqual(result["p0_p1_closure"], "NOT_ATTESTED")
            self.assertEqual(len(result["bugs"]), 15)
            # Replacing two distinct redlines with the same byte sequence
            # must fail instead of treating 15 IDs as independently reviewed.
            (images / "a2-redline-V14-1440.png").write_bytes(
                (images / "a2-redline-V15-1440.png").read_bytes())
            with self.assertRaisesRegex(ValueError, "duplicate/reused screenshot"):
                a2_visual_evidence("a"*40, images, output)
            (images / "a2-redline-V14-1440.png").write_bytes(
                png(1440,350,b"a2-redline-V14"))
            self.assertEqual(json.loads(output.read_text("utf-8"))["head_sha"], "a"*40)
            (images / "a2-redline-V15-390.png").write_bytes(b"garbage")
            with self.assertRaisesRegex(ValueError, "invalid/empty PNG"):
                a2_visual_evidence("a"*40, images, output)



if __name__ == "__main__":
    unittest.main()
