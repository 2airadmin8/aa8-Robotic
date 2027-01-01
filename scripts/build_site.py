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
    from . import prerender_resources
    from .prerender_product_cards import render_html as render_product_cards
else:
    import prerender_resources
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


def product_support(html, relative):
    """Build shared catalogue and hand-off links from the existing public projection."""
    from html import escape
    from urllib.parse import urlencode

    route = relative.as_posix()
    prefix = page_prefix(relative)
    catalogue = json.loads((ROOT / "data/products.json").read_text("utf-8")).get("products", [])
    if not catalogue:
        return html
    catalogue = [p for p in catalogue if p.get("visibility")=="public" and p.get("detailPage")]
    products = {p["detailPage"]:p for p in catalogue}
    current = products.get(route)
    makers = {"unitree":"Unitree","agibot":"AGIBOT","limx":"LimX","tianji":"Tianji"}
    pilots = ["products/unitree-g1-d.html","products/unitree-go2.html"]

    def link(url, label, key=""):
        return f'<a data-guide="{key}" href="{escape(prefix+url)}">{escape(label)} <span aria-hidden="true">→</span></a>'

    def contact(product, note, key):
        query = {"message":note, "source_page":canonical_url(relative)}
        if product:
            query.update(product=product["name"], maker=makers[product["manufacturerId"]])
        return link("contact.html?"+urlencode(query), "この条件で相談する", key)

    def cards(brand=None):
        items = []
        for maker, name in makers.items():
            group = [p for p in catalogue if p["manufacturerId"]==maker]
            if not group or (brand and brand!=maker):
                continue
            for p in group if brand else group[:1]:
                title = p["name"] if brand else name
                target = p["detailPage"] if brand or len(group)==1 else f"manufacturers/{maker}.html#model-guide"
                caption = p["categoryLabel"] if brand else f'掲載 {len(group)} 機種'
                items.append(f'<a data-model="{p["id"] if brand else maker}" href="{prefix}{target}">'
                             f'<img width="148" height="112" src="{prefix}{p["image"]}" alt="">'
                             f'<small>{escape(caption)}</small><b>{escape(title)}　→</b></a>')
        return '<div class="aa14-grid">'+"".join(items)+'</div>'

    title = "メーカーから探す"
    body = ""
    early = False
    if route in ("products.html","manufacturers.html","index.html"):
        early = route=="manufacturers.html"
        body = link("manufacturers.html#model-guide","メーカー一覧を見る","makers") if route=="index.html" else ""
        if route=="products.html":
            body += '<h3 id="lab-guide">大学・研究室向け導入支援資料から相談する</h3>'
            for path in pilots:
                p = products[path]
                body += contact(p, PUBLIC_GUIDE_PDF.name+" を参照しました。"+p["name"]+" の導入相談を希望します。","lab-"+p["id"]).replace("この条件", p["name"])
        body += cards()+link("resources.html#model-guide","資料・動画")+link("faq.html#model-guide","購入後のご相談")
    elif route in ("manufacturers/unitree.html","manufacturers/agibot.html"):
        early = True
        brand = relative.stem
        title = makers[brand]+" 製品一覧"
        body = '<h3>本体</h3>'+cards(brand)
        body += '<details><summary>周辺機器・旧モデル</summary><p>ご使用中の型番と構成をお知らせください。販売終了品の修理・部品供給は個別に確認します。</p>'+link("faq.html#model-guide","購入後のご相談")+'</details>'
        body += '<details><summary>仕様変更・取扱情報</summary><p>型番や出荷時期によって標準付属品が異なる場合があります。メーカーの生産終了と当社の取扱終了は分けてご案内します。</p>'
        for path in pilots if brand=="unitree" else ["products/agibot-g2.html","products/agibot-x2-edu.html"]:
            body += link(path+"#model-guide",products[path]["name"]+" の構成を確認")
        body += '</details>'+link("resources.html#model-guide","資料・動画")+link("products.html","機種を比較する")
    elif current:
        title = "仕様変更・周辺機器の確認"
        name = current["name"]
        detail = {"Unitree G1-D":"ハンド・計算機・標準電池と追加品", "Unitree Go2":"グレード・出荷地域・同梱電池と追加電池の合計本数"}.get(name,"標準構成とオプション")
        body = f'<p>{escape(detail)}を確認します。見積済み・購入済みの場合は、当時の構成を基に変更の影響をご案内します。</p>'
        body += contact(current,"仕様変更の対象確認を希望します。確認項目："+detail,"revision")
        body += link("resources.html#model-guide","技術資料・動画")+link("faq.html#model-guide","購入済みの機器への影響を確認","support")
    elif route=="resources.html":
        early = True
        title="資料ダウンロード・動画"
        body = '<p>登録不要。資料の閲覧やご相談でメール配信に登録されることはありません。</p>'
        body += link("assets/pdf/"+PUBLIC_GUIDE_PDF.name,"大学・研究室向け導入支援（PDF）","pdf")
        body += link("products.html#lab-guide","資料をもとに機種を選ぶ","select")
        body += contact(None,"大学・研究室向け導入支援資料を参照しました。機種選定の相談を希望します。","guide")
        body += '<h3>開発資料・メーカー公式情報</h3>'
        body += link("guides/unitree-sdk.html","Unitree SDK")+link("guides/agibot-sdk.html","AGIBOT SDK")
        body += '<a href="https://support.unitree.com/main/en">Unitree 公式開発資料（英語） ↗</a>'
        body += '<h3>製品動画・対応機種</h3>'+link(pilots[1]+"#media","Go2 公式デモ・実演条件","film")
        body += link("compare/unitree-vs-agibot.html","メーカー比較")+link("products.html","機種を比較する")
    elif route=="faq.html":
        title="ご購入後の部品・仕様の確認"
        body='<p>お手元の型番と購入時の構成を確認します。型番が分からない場合もご相談ください。</p>'
        for path in pilots:
            p=products[path]
            body+=link(path+"#model-guide",p["name"]+" の構成確認","owner-"+p["id"])
        body+=contact(products[pilots[1]],"Go2 の追加電池について、購入時の型番との適合確認を希望します。","battery")
    elif route=="cases.html":
        title="実演・納品構成の違い"
        body="<p>メーカーの実演は、当社の実測結果や納入時の動作保証とは異なります。機種・使用条件をご確認ください。</p>"+link("resources.html#model-guide","資料と動画を確認")
    if not body:
        return html
    tag = "aside" if current or route in ("index.html","resources.html","cases.html") else "section"
    module = f'<{tag} class="aa14" id="model-guide" aria-label="{escape(title)}"><h2>{title}</h2>{body}</{tag}>'
    if route=="resources.html":
        # Keep the existing hero/tool/purpose sibling chain and its responsive spacing.
        tool = '<section class="section section-tight">'
        return html.replace(tool, tool+module, 1)
    if early:
        return re.sub(r"(<main\b[^>]*>)",lambda m:m[0]+module,html,count=1)
    return html.replace("</main>",module+"</main>",1)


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
    if not isolated_preview:
        html = product_support(html, relative)
    return html


# P0-07. Resolve only spacing declarations, never font sizes, widths or breakpoints.
_SPACE_DECL = re.compile(
    r"""(?s)/\*.*?\*/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|"""
    r"(?P<prop>(?<![\w-])(?:padding|margin)(?:-(?:inline|block)(?:-start|-end)?|-(?:left|right|top|bottom))?"
    r"|(?<![\w-])(?:row-|column-|grid-)?gap)\s*:\s*(?P<value>(?:[^;{}'\"/]|/(?!\*))+)(?=[;}]|$)"
)
_SPACE_PART = re.compile(
    r"(?P<protected>(?<![\w-])(?:var|env|url)\()|(?P<paren>[()])|(?<![\w.-])(?P<px>\d+)px\b",
    re.IGNORECASE,
)


def bind_spacing(css: str, scale: dict) -> str:
    """Bind spacing units, preserving nested variable fallbacks and optical offsets."""
    def declaration(match):
        value = match["value"]
        if not value:
            return match[0]

        protected_depth = 0

        def unit(part):
            nonlocal protected_depth
            if part["protected"]:
                protected_depth += 1
            elif protected_depth and part["paren"]:
                protected_depth += 1 if part[0] == "(" else -1
            elif not protected_depth and part["px"] in scale:
                return f"var(--aa8-space-{part['px']}, {part[0]})"
            return part[0]

        return match[0][:-len(value)] + _SPACE_PART.sub(unit, value)
    return _SPACE_DECL.sub(declaration, css)


def bind_inline_spacing(html: str, scale: dict) -> str:
    def replace(match):
        if match["css"] is None:
            return match[0]
        return match["open"] + bind_spacing(match["css"], scale) + match["close"]
    return re.sub(
        r"""(?is)<!--.*?-->|<script\b[^>]*>.*?</script>|(?P<open><style\b[^>]*>|\sstyle=(?P<q>["']))"""
        r"""(?P<css>.*?)(?P<close>(?(q)(?P=q)|</style>))""", replace, html)


def build_output(page_results: list[PageResult], findings: list[str], source_files: list[Path] | None = None) -> None:
    for source in (HEADER_SOURCE, FOOTER_SOURCE, SOURCE_GUIDE_PDF):
        if not source.is_file():
            raise FileNotFoundError(f"Missing required source: {source.relative_to(ROOT)}")
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir(parents=True)
    scale = json.loads((ROOT / "ops/brand-preview/figma-product-v33-tokens.json").read_text("utf-8"))["spacing"]
    spacing_root = ":root {\n" + "".join(
        f"  --aa8-space-{key}: {token['$value']};\n" for key, token in scale.items()
    ) + "}\n"

    resource_path = Path("data/resources.json")
    resources = None
    for source in source_files if source_files is not None else iter_source_files():
        relative = source.relative_to(ROOT)
        if relative in (resource_path, Path("resources.html")) and resources is None:
            resources = json.loads((ROOT / resource_path).read_text(encoding="utf-8"))
            resources["resources"] = [prerender_resources.public_item(row) for row in resources["resources"]]
            if not resources["resources"]:
                raise ValueError("Empty resource catalog")
        destination = OUTPUT / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source.suffix.lower() == ".html":
            markup = build_html(source.read_text(encoding="utf-8"), relative)
            if relative == Path("index.html") and "home-product-grid" in markup:
                catalog = json.loads((ROOT / "data" / "products.json").read_text(encoding="utf-8"))
                markup, grids = render_product_cards(markup, relative, catalog["products"])
                if grids != 1:
                    raise ValueError("Expected one homepage product grid for pre-rendering")
            if relative == Path("resources.html"):
                markup, roots = prerender_resources.process_html(markup, resources["resources"])
                if roots != 1:
                    raise ValueError("Expected one resource catalog")
            destination.write_text(bind_inline_spacing(markup, scale), encoding="utf-8")
        elif relative == resource_path:
            destination.write_text(json.dumps(resources, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        elif relative.parts[:2] == ("assets", "css") and source.suffix == ".css":
            css = bind_spacing(source.read_text(encoding="utf-8"), scale)
            if source.name == "main-site-experience.css":
                css = spacing_root + css
            destination.write_text(css, encoding="utf-8")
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
    if __package__:
        from .hp_design_contract import validate_design_master
    else:
        from hp_design_contract import validate_design_master
    try:
        validate_design_master()
        source_files = iter_source_files()
    except (RuntimeError, ValueError, KeyError, OSError) as exc:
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
