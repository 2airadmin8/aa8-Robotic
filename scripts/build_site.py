#!/usr/bin/env python3
"""Validate and build the AirAdmin8 Robotics static site.

Header and footer have exactly one source of truth:
- includes/site-header.html
- includes/site-footer.html
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import shutil
import sys
from dataclasses import asdict, dataclass
from html.parser import HTMLParser
from pathlib import Path

if __package__:
    from .prerender_product_cards import render_html as render_product_cards
else:
    from prerender_product_cards import render_html as render_product_cards

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "_site"
EXCLUDED_DIRS = {".git", ".github", "_site", "scripts", "includes", "tests", "docs", "ops", "node_modules", "test-results", "playwright-report"}
# Internal contract stays out of public /data; website product catalog remains public.
EXCLUDED_INTERNAL_FILES = {Path("data/hp-page-family-contract-v1.json")}
BUILD_VERSION = os.environ.get("GITHUB_SHA", "local-dev")[:12]
PRODUCTION_ORIGIN = "https://robotics.air-admin8.co.jp"
HEADER_SOURCE = ROOT / "includes" / "site-header.html"
FOOTER_SOURCE = ROOT / "includes" / "site-footer.html"
SOURCE_GUIDE_PDF = ROOT / "assets" / "pdf" / "AirAdmin8_AI_Robotics_Support_for_University_Labs.pdf"
PUBLIC_GUIDE_PDF = OUTPUT / "assets" / "pdf" / "AirAdmin8_AI_Robotics_Support_for_University_Labs.pdf"


@dataclass
class PageResult:
    path: str
    title: str
    description_length: int
    h1_count: int
    link_count: int
    image_count: int


class DocumentParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []
        self.ids: list[str] = []
        self.title_parts: list[str] = []
        self.description = ""
        self.canonical = ""
        self.h1_count = 0
        self.image_alts: list[str | None] = []
        self.html_lang = ""
        self.viewport = ""
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {key: value or "" for key, value in attrs}
        if tag == "html":
            self.html_lang = values.get("lang", "").strip()
        if "id" in values:
            self.ids.append(values["id"])
        if tag in {"a", "link", "script", "img"}:
            attr = {"a": "href", "link": "href", "script": "src", "img": "src"}[tag]
            if values.get(attr):
                self.links.append(values[attr])
        if tag == "img":
            self.image_alts.append(values.get("alt") if "alt" in values else None)
        if tag == "meta" and values.get("name") == "description":
            self.description = values.get("content", "").strip()
        if tag == "meta" and values.get("name") == "viewport":
            self.viewport = values.get("content", "").strip()
        if tag == "link" and "canonical" in values.get("rel", "").split():
            self.canonical = values.get("href", "").strip()
        if tag == "title":
            self._in_title = True
        if tag == "h1":
            self.h1_count += 1

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)

    @property
    def title(self) -> str:
        return "".join(self.title_parts).strip()


def iter_source_files() -> list[Path]:
    """Fail closed: only Git-indexed files in this checkout may be published.

    Working directories often contain untracked preview HTML and QA artifacts.
    A directory denylist alone cannot distinguish them from reviewed sources.
    The index also includes newly added files on a development branch, while
    the protected CI checkout contains only exact-commit reviewed sources.
    """
    try:
        listing = subprocess.run(
            ["git", "ls-files", "--cached", "--full-name", "-z"],
            cwd=ROOT, check=True, capture_output=True,
        )
    except (OSError, subprocess.CalledProcessError) as exc:
        raise RuntimeError("BUILD_SOURCE_HOLD: Git index unavailable") from exc
    files: list[Path] = []
    for raw in listing.stdout.split(b"\0"):
        if not raw:
            continue
        relative = Path(raw.decode("utf-8"))
        if relative.is_absolute() or ".." in relative.parts:
            raise RuntimeError(f"BUILD_SOURCE_HOLD: unsafe Git path {relative}")
        if any(part in EXCLUDED_DIRS for part in relative.parts) or relative in EXCLUDED_INTERNAL_FILES:
            continue
        path = ROOT / relative
        if path.is_symlink() or any(parent.is_symlink() for parent in path.parents if parent != ROOT.parent):
            raise RuntimeError(f"BUILD_SOURCE_HOLD: symlink source {relative}")
        if not path.is_file():
            raise RuntimeError(f"BUILD_SOURCE_HOLD: indexed source missing {relative}")
        files.append(path)
    if not files:
        raise RuntimeError("BUILD_SOURCE_HOLD: no indexed public sources")
    return files


def parse_document(path: Path) -> DocumentParser:
    parser = DocumentParser()
    parser.feed(path.read_text(encoding="utf-8"))
    return parser


def validate_json(fatal_errors: list[str], source_files: list[Path] | None = None) -> None:
    for path in source_files if source_files is not None else iter_source_files():
        if path.suffix.lower() != ".json":
            continue
        relative = path.relative_to(ROOT)
        if any(part in EXCLUDED_DIRS for part in relative.parts) or relative in EXCLUDED_INTERNAL_FILES:
            continue
        try:
            json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            fatal_errors.append(f"JSON error: {relative}: {exc}")


def validate_html(findings: list[str], source_files: list[Path] | None = None) -> list[PageResult]:
    results: list[PageResult] = []
    for path in source_files if source_files is not None else iter_source_files():
        if path.suffix.lower() != ".html":
            continue
        relative = path.relative_to(ROOT)
        if any(part in EXCLUDED_DIRS for part in relative.parts) or relative in EXCLUDED_INTERNAL_FILES:
            continue
        try:
            parser = parse_document(path)
        except (UnicodeDecodeError, OSError) as exc:
            findings.append(f"Unreadable HTML: {relative}: {exc}")
            continue
        if path.name != "404.html":
            if not parser.title:
                findings.append(f"Missing title: {relative}")
            if not parser.description:
                findings.append(f"Missing meta description: {relative}")
            if not parser.canonical:
                findings.append(f"Missing canonical: {relative}")
            if parser.h1_count != 1:
                findings.append(f"Expected exactly one h1, found {parser.h1_count}: {relative}")
        results.append(PageResult(str(relative), parser.title, len(parser.description), parser.h1_count, len(parser.links), len(parser.image_alts)))
    return results


def page_prefix(relative: Path) -> str:
    return "../" * len(relative.parent.parts)


def canonical_url(relative: Path) -> str:
    if relative.as_posix() == "index.html":
        return f"{PRODUCTION_ORIGIN}/"
    return f"{PRODUCTION_ORIGIN}/{relative.as_posix()}"


def shared_markup(source: Path, prefix: str) -> str:
    markup = source.read_text(encoding="utf-8").strip()
    return re.sub(r'(?P<attr>(?:href|src|srcset)=["\'])/', rf'\g<attr>{prefix}', markup)


def replace_required_block(html: str, tag: str, class_name: str, replacement: str, relative: Path) -> str:
    pattern = re.compile(
        rf'<{tag}\b(?=[^>]*class=["\'][^"\']*\b{re.escape(class_name)}\b[^"\']*["\'])[^>]*>.*?</{tag}>',
        re.I | re.S,
    )
    if not pattern.search(html):
        raise ValueError(f"{relative}: {tag}.{class_name} not found")
    return pattern.sub(replacement, html, count=1)


def rewrite_canonical(html: str, relative: Path) -> str:
    expected = canonical_url(relative)
    pattern = re.compile(
        r'<link\b(?=[^>]*\brel=["\'][^"\']*\bcanonical\b[^"\']*["\'])[^>]*>',
        re.I,
    )
    replacement = f'<link rel="canonical" href="{expected}">'
    if pattern.search(html):
        return pattern.sub(replacement, html, count=1)
    if "</head>" in html:
        return html.replace("</head>", f"  {replacement}\n</head>", 1)
    raise ValueError(f"{relative}: </head> not found for canonical injection")


def apply_corporate_product_v33(html: str, relative: Path, isolated_preview: bool) -> str:
    """Apply the V3.3 *visual* build layer, not a product data migration.

    Shared corporate shell/font applies to public Robotics pages. The single
    V3.3 specifications owner is linked only on product catalog pages.
    Historical/isolated A2 Preview is intentionally not reclassified as public.
    """
    if isolated_preview:
        return html

    def corporate_body(match: re.Match[str]) -> str:
        tag = match.group(0)
        if "aa8-corporate-v1" in tag:
            return tag
        klass = re.search(r'\bclass=(["\'])(.*?)\1', tag, flags=re.I | re.S)
        if klass:
            original = klass.group(2)
            value = f'{original} aa8-corporate-v1'.strip()
            return tag[:klass.start(2)] + value + tag[klass.end(2):]
        return tag[:-1] + ' class="aa8-corporate-v1">'

    html, count = re.subn(r'<body\b[^>]*>', corporate_body, html, count=1, flags=re.I)
    if count != 1:
        raise ValueError(f"{relative}: corporate V3.3 body missing")

    # Original mother site loads these Japanese/Latin families. Preserve
    # fallback; do not reuse WordPress jQuery, zoom lock or minute-busting CSS.
    if "fonts.googleapis.com/css2?family=Noto" not in html:
        fonts = (
            '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
            '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
            '<link rel="stylesheet" '
            'href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700;900'
            '&amp;family=Noto+Serif+JP:wght@400'
            '&amp;family=Poppins:wght@400;500;700;900&amp;display=swap">'
        )
        html = html.replace("</head>", fonts + "\n</head>", 1)

    is_public_product = (
        relative.parts[0] == "products"
        and 'data-aa8-product-standard="3.1"' in html
    )
    if is_public_product:
        main = re.compile(r'<main\b(?=[^>]*data-aa8-product-standard=["\']3\.1["\'])[^>]*>', re.I)
        if 'data-aa8-visual-version="3.3"' not in html:
            html, count = main.subn(
                lambda m: m.group(0)[:-1] + ' data-aa8-visual-version="3.3">',
                html, count=1,
            )
            if count != 1:
                raise ValueError(f"{relative}: V3.3 visual scope missing product main")
        if "assets/css/product-standard-v33.css" not in html:
            stylesheet = (
                f'<link rel="stylesheet" href="{page_prefix(relative)}'
                f'assets/css/product-standard-v33.css?v={BUILD_VERSION}">'
            )
            html = html.replace("</head>", stylesheet + "\n</head>", 1)
    return html


def build_html(html: str, relative: Path) -> str:
    prefix = page_prefix(relative)
    isolated_preview = '<meta name="robots" content="noindex,nofollow">' in html and 'data-product-factory="g1-v1"' in html
    # Original previews may already contain the official footer runtime;
    # replace it together with the footer instead of installing it twice.
    html = re.sub(r'\s*<script\b(?=[^>]*\bdata-aa8-menu-runtime=["\']true["\'])[^>]*>[\s\S]*?</script>', "", html, flags=re.I)
    html = replace_required_block(html, "header", "site-header", shared_markup(HEADER_SOURCE, prefix), relative)
    footer_markup = shared_markup(FOOTER_SOURCE, prefix)
    if not isolated_preview:
        # For normal site builds the external mobile-qa.js owns menu events.
        # Keep footer inline runtime only in isolated Factory previews.
        footer_markup = re.sub(
            r'\s*<script\b(?=[^>]*\bdata-aa8-menu-runtime=["\']true["\'])[^>]*>[\s\S]*?</script>',
            "",
            footer_markup,
            flags=re.I,
        )
    html = replace_required_block(html, "footer", "footer", footer_markup, relative)
    if not isolated_preview:
        html = rewrite_canonical(html, relative)

    html = re.sub(r'assets/css/site\.css(?:\?v=[^"\']+)?', f'assets/css/site.css?v={BUILD_VERSION}', html)
    html = re.sub(r'assets/js/site\.js(?:\?v=[^"\']+)?', f'assets/js/site.js?v={BUILD_VERSION}', html)

    mobile_css = f'<link rel="stylesheet" href="{prefix}assets/css/mobile-qa.css?v={BUILD_VERSION}">'
    if "assets/css/mobile-qa.css" not in html and "</head>" in html:
        html = html.replace("</head>", f"  {mobile_css}\n</head>", 1)

    scripts: list[str] = []
    if not isolated_preview:
        if "assets/js/mobile-qa.js" not in html:
            scripts.append(f'<script src="{prefix}assets/js/mobile-qa.js?v={BUILD_VERSION}" defer></script>')
        # Production-only analytics/SEO scripts never enter isolated Preview.
        if relative.as_posix() in {"contact.html", "products/agibot-x2-edu.html", "products/unitree-g1.html", "products/unitree-g1-plus.html", "products/unitree-h2-d.html", "products/unitree-h2.html", "products/unitree-h2-x.html"} or 'data-product-factory="g1-v1"' in html:
            if "assets/js/analytics-events.js" not in html:
                scripts.append(f'<script src="{prefix}assets/js/analytics-events.js?v={BUILD_VERSION}" defer></script>')
        elif "assets/js/seo.js" not in html:
            scripts.append(f'<script src="{prefix}assets/js/seo.js?v={BUILD_VERSION}" defer></script>')
    if scripts and "</body>" in html:
        html = html.replace("</body>", "\n".join(scripts) + "\n</body>", 1)
    html = apply_corporate_product_v33(html, relative, isolated_preview)
    return html


def build_output(page_results: list[PageResult], findings: list[str], source_files: list[Path] | None = None) -> None:
    for source in (HEADER_SOURCE, FOOTER_SOURCE, SOURCE_GUIDE_PDF):
        if not source.is_file():
            raise FileNotFoundError(f"Missing required source: {source.relative_to(ROOT)}")
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir(parents=True)

    for source in source_files if source_files is not None else iter_source_files():
        relative = source.relative_to(ROOT)
        destination = OUTPUT / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source.suffix.lower() == ".html":
            markup = build_html(source.read_text(encoding="utf-8"), relative)
            if relative == Path("index.html") and "home-product-grid" in markup:
                catalog = json.loads((ROOT / "data" / "products.json").read_text(encoding="utf-8"))
                markup, grids = render_product_cards(markup, relative, catalog["products"])
                if grids != 1:
                    raise ValueError("Expected one homepage product grid for pre-rendering")
            destination.write_text(markup, encoding="utf-8")
        else:
            shutil.copy2(source, destination)

    PUBLIC_GUIDE_PDF.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SOURCE_GUIDE_PDF, PUBLIC_GUIDE_PDF)
    if PUBLIC_GUIDE_PDF.stat().st_size != SOURCE_GUIDE_PDF.stat().st_size:
        raise OSError("Published PDF alias size does not match source PDF")

    report = {
        "status": "passed_with_findings" if findings else "passed",
        "build_version": BUILD_VERSION,
        "html_pages": len(page_results),
        "findings": findings,
        "pages": [asdict(result) for result in page_results],
    }
    (OUTPUT / "qa-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")


def complete_vercel_preview() -> None:
    """The Vercel preview job invokes this entry point, not the Pages workflow."""
    if os.environ.get("VERCEL_ENV") != "preview":
        return
    # Match the reviewed CI order. Draft product fixtures are generated by the
    # existing Vercel command after this function, never by the public site build.
    for stage in ("generate_glossary", "generate_legacy_redirects",
                  "inject_static_meta", "inject_structured_data", "apply_site_assets",
                  "verify_glossary", "verify_asset_fingerprints"):
        subprocess.run([sys.executable, str(ROOT / "scripts" / (stage + ".py"))],
                       cwd=ROOT, check=True)
    routes = json.loads((ROOT / "docs/governance/hp-ui-quality-contract-v1.json")
                        .read_text(encoding="utf-8"))["r3Routes"]
    verify_preview_routes(OUTPUT, routes)
    print(f"Preview routes verified: {len(routes)} including S072 and both SDK guides.")


def verify_preview_routes(site: Path, routes: dict[str, str]) -> None:
    """Require generated content, not just a custom 404 response or an empty file."""
    if len(routes) != 92 or len(set(routes.values())) != 92:
        raise ValueError("R3 preview requires 92 distinct URLs")
    for page_id, url in routes.items():
        path = site / (url.lstrip("/") or "index.html")
        if not url.startswith("/") or not path.resolve().is_relative_to(site.resolve()):
            raise ValueError(f"Invalid preview path: {page_id}")
        if not path.is_file() or path.stat().st_size == 0:
            raise ValueError(f"Missing preview page: {page_id} {url}")
    ros = (site / routes["S072"].lstrip("/")).read_text(encoding="utf-8")
    links = [f'href="..{routes[key]}"' for key in ("S034", "S038")]
    if "ROS 2" not in ros or not all(link in ros for link in links):
        raise ValueError("S072 requires ROS 2 and both SDK links")


def main() -> int:
    fatal_errors: list[str] = []
    findings: list[str] = []
    try:
        source_files = iter_source_files()
    except (RuntimeError, UnicodeError) as exc:
        print(f"FATAL: {exc}")
        return 1
    validate_json(fatal_errors, source_files)
    pages = validate_html(findings, source_files)
    for finding in findings:
        print(f"QA: {finding}")
    if fatal_errors:
        for error in fatal_errors:
            print(f"FATAL: {error}")
        return 1
    try:
        build_output(pages, findings, source_files)
        complete_vercel_preview()
    except Exception as exc:  # noqa: BLE001
        print(f"FATAL: Build failed: {exc}")
        return 1
    print(f"Build completed. {len(pages)} HTML pages were written to _site.")
    print(f"Published PDF alias: {PUBLIC_GUIDE_PDF.relative_to(OUTPUT)}")
    print(f"QA report: _site/qa-report.json ({len(findings)} finding(s)).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
