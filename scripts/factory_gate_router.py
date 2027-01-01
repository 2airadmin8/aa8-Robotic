#!/usr/bin/env python3
"""General PR Factory gate router; reports only, never launches workers or releases."""
import argparse
from datetime import timedelta
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
STEPS = ("regression", "build", "browser", "release", "source_clean")
OUTCOMES = {"success", "failure", "cancelled", "skipped", "unknown"}

# Home/Corporate shared UI belongs to the EXISTING Factory gate, not a new
# product SKU or a parallel runner. Explicit paths only: unknown changes stay
# NO_PRODUCT_SCOPE, and Product Master changes remain INPUT_REQUIRED.
HOME_PAGE_PATHS = frozenset({
    "index.html",
    "assets/css/home-hero.css",
    "assets/css/hero-lineup.css",
    "assets/img/top/agility.jpg", "assets/img/top/lidar.jpg", "assets/img/top/terrain.jpg",
    "assets/img/robot-category-lineup.svg",
    "tests/hub-pages-visual.spec.js",
})
SHARED_UI_PATHS = frozenset({
    "assets/css/product-cards-v2.css",
    "assets/js/product-cards-v2.js",
    "assets/css/main-site-experience.css",
    "assets/js/seo.js",
    "assets/css/hikari-v2.css", "assets/js/hikari-top.js",
    "assets/js/contact-v2.js", "contact.html", "contact-thanks.html",
    "scripts/prerender_product_cards.py", "tests/hp-shared-governance.spec.js",
    "guides/unitree-g1-d-price.html", "guides/unitree-go2-price.html",
    "support/robot-introduction-cost.html", "use-cases/inspection-patrol.html",
    "use-cases/research-education.html",
    "assets/css/corporate-header.css",
    "tests/ui-quality-contract.spec.js",
})


def check(expr, msg):
    if not expr:
        raise ValueError(msg)

def discover(root, paths):
    master = json.loads((root / "data/products.json").read_text(encoding="utf8"))
    official = {p["id"]: p for p in master["products"]}
    pilots = {}
    for file in (root / "tests/fixtures").glob("*/product.json"):
        obj = json.loads(file.read_text(encoding="utf8"))
        pid = obj.get("id")
        check(pid and pid not in official and pid not in pilots, "Pilot ProductID collision")
        check(obj.get("pageFactory", {}).get("releaseReady") is False, "Unsafe pilot releaseReady")
        pilots[pid] = (obj, file.relative_to(root).as_posix())
    found, ambiguous, global_change = set(), [], False
    home_change, shared_ui_change = False, False
    for filename in paths:
        check(not filename.startswith("/") and "\\" not in filename and ".." not in Path(filename).parts,
              "Invalid changed path")
        if filename == "data/products.json":
            ambiguous.append(filename)
        home_change = home_change or filename in HOME_PAGE_PATHS
        shared_ui_change = shared_ui_change or filename in SHARED_UI_PATHS
        if filename in {"includes/site-header.html", "includes/site-footer.html",
                        "assets/js/mobile-qa.js",
                        "docs/governance/hp-ui-quality-contract-v1.json",
                        "scripts/factory_gate_router.py",
                        "scripts/factory_autofix_policy.py",
                        "scripts/deepseek_factory_autofix.py",
                        "scripts/product_factory.py", "scripts/product_page_standard_v31.py",
                        "scripts/templates/g1_factory_v1.html",
                        "assets/css/site.css", "assets/css/shared-layout.css",
                        "assets/css/g1-product.css", "assets/css/g1-factory-v1.css",
                        "assets/css/g1-factory-v3.css", "assets/css/product-standard-v31.css",
                        "assets/js/site.js"}:
            global_change = True
        for pid, obj in official.items():
            refs = [obj.get("detailPage"), obj.get("image")]
            refs += [im.get("src") for im in obj.get("pageFactory", {}).get("images", [])]
            if filename in refs:
                found.add(pid)
        for pid, (obj, fixture) in pilots.items():
            if filename == fixture or filename.startswith(fixture.rsplit("/", 1)[0] + "/"):
                found.add(pid)
    # Shared Factory/source/template changes are GLOBAL, even when the same
    # PR also carries one A2 fixture. The previous label falsely said PRODUCT.
    scope = ("INPUT_REQUIRED" if ambiguous else
             "GLOBAL_FACTORY" if global_change else
             "UI_SHARED" if shared_ui_change else
             "MULTI_PRODUCT" if len(found) > 1 else "PRODUCT" if found else
             "HOME_PAGE" if home_change else
             "NO_PRODUCT_SCOPE")
    # G0 impact analysis is run BEFORE a repair can be proposed.
    # Shared CSS/header/footer changes fan out across EVERY public Product
    # Master page, not merely the one from a CEO screenshot.
    contract_file = root / "docs/governance/hp-ui-quality-contract-v1.json"
    r3_routes = {}
    if scope in ("UI_SHARED", "HOME_PAGE", "GLOBAL_FACTORY"):
        check(contract_file.is_file(), "UI_QUALITY_CONTRACT_MISSING")
        quality = json.loads(contract_file.read_text(encoding="utf8"))
        check(quality.get("schemaVersion") == "aa8-ui-quality-contract-v1",
              "UI_QUALITY_CONTRACT_INVALID")
        check(len(quality.get("pageMatrix", [])) >= 10 and quality.get("rules"),
              "UI_QUALITY_RULES_INCOMPLETE")
        r3_routes = quality.get("r3Routes", {})
        required = {f"S{i:03}" for i in range(1, 88)} | {"N01", "N02", "N03", "N05", "N06"}
        check(set(r3_routes) == required and len(set(r3_routes.values())) == 92 and
              r3_routes["S001"] == "/" and r3_routes["S087"] == "/index.html" and
              all(re.fullmatch(r"/(?:[A-Za-z0-9_/-]+[.]html)?", path) and "//" not in path
                  for path in r3_routes.values()), "R3_REGRESSION_MATRIX_INVALID")
        hubs = [item["path"] for item in quality["pageMatrix"]]
        if scope == "HOME_PAGE":
            affected_pages = ["index.html", "products.html"]
        else:
            affected_pages = list(dict.fromkeys(
                hubs + [p["detailPage"] for p in official.values()
                        if p.get("detailPage")]))
        quality_rule_ids = [row["id"] for row in quality["rules"]]
    else:
        affected_pages = (["products.html"] + [
            official[x]["detailPage"] for x in sorted(found)
            if x in official and official[x].get("detailPage")
        ]) if found else []
        quality_rule_ids = []
    facts = {}
    for pid, (obj, fixture) in pilots.items():
        if pid not in found:
            continue
        maker = root / Path(fixture).parent / "maker-live-contract.json"
        if not maker.is_file():
            facts[pid] = {"maker_contract": "NOT_PRESENT",
                          "human_semantic_signoff": "NOT_ATTESTED"}
            continue
        contract = json.loads(maker.read_text(encoding="utf8"))
        rows = [row for group in contract.get("categories", [])
                for row in group.get("rows", [])]
        check(rows and all(isinstance(row.get("models"),dict) for row in rows),
              "Maker data contract malformed: "+pid)
        fact_status = {row.get("review_status","UNKNOWN") for row in rows}
        tech_file = root / Path(fixture).parent / "independent-technical-fact-review-74.json"
        technical = json.loads(tech_file.read_text(encoding="utf8")) if tech_file.is_file() else {}
        facts[pid] = {
            "manufacturer_source": contract.get("source_url"),
            "maker_rows": len(rows),
            "model_cells": sum(len(row["models"]) for row in rows),
            "row_review_statuses": sorted(fact_status),
            "independent_technical_semantic_review":
                "PASS_REFERENCE_ONLY" if technical.get("status") == "TECH_SEMANTIC_QA_PASS"
                and technical.get("errors") == [] else "HOLD_OR_NOT_RECORDED",
            "human_semantic_signoff": "NOT_ATTESTED",
            "evidence_source_code_sha": technical.get("reviewed_source_code_commit","UNKNOWN"),
        }
    return {"ids": sorted(found), "global_factory_change": global_change,
            "ambiguous": ambiguous, "master_count": len(official), "fixture_count": len(pilots),
            "work_scope": scope, "pilot_fact_quality": facts,
            "quality_contract": "docs/governance/hp-ui-quality-contract-v1.json",
            "quality_rule_ids": quality_rule_ids,
            "r3_regression_required": bool(r3_routes),
            "r3_regression_paths": r3_routes,
            "affected_pages": affected_pages,
            "affected_page_count": len(affected_pages),
            "home_ui_regression_required": home_change or shared_ui_change,
            "all_13_public_product_regression_required": global_change or shared_ui_change}

def route(pr, sha, outcomes, scope, at):
    check(isinstance(pr, int) and pr > 0, "Invalid PR number")
    check(re.fullmatch("[0-9a-f]{40}", sha) is not None, "Invalid HEAD SHA")
    check(set(outcomes) == set(STEPS) and all(v in OUTCOMES for v in outcomes.values()),
          "Incomplete CI evidence")
    fails = [k for k in STEPS if outcomes[k] in ("failure", "cancelled")]
    gaps = [k for k in STEPS if outcomes[k] in ("unknown", "skipped")]
    if scope["work_scope"] == "NO_PRODUCT_SCOPE":
        state, gate, owner, action = ("NOT_APPLICABLE", "NONE", "Existing PR owner",
                                     "Continue normal PR checks, no Factory task inferred")
    elif fails:
        state, gate, owner, action = ("RETURN_TO_DEV", "CI", "AA8-N-018 development workstation",
                                     "Fix failed CI: " + ", ".join(fails) + "; add regression; retry in same PR")
    elif gaps:
        state, gate, owner, action = ("HOLD_EVIDENCE", "CI", "AA8-N-018 development workstation",
                                     "Missing CI evidence: " + ", ".join(gaps) + "; SKIP is not PASS")
    elif scope["ambiguous"]:
        state, gate, owner, action = ("INPUT_REQUIRED", "G0", "Product Master owner",
                                     "Determine specific changed ProductIDs; cannot infer from Master diff alone")
    elif scope["work_scope"] in ("HOME_PAGE", "UI_SHARED"):
        state, gate, owner, action = (
            "WAIT_UI_INDEPENDENT_QA", "G2",
            "AA8-N-015 independent QA workstation",
            "Check real final-artifact home PC1440/1280 SP640/390/360, "
            "all card bounding boxes, screenshots and links at exact HEAD")
    elif scope["global_factory_change"]:
        state, gate, owner, action = ("WAIT_FACTORY_QA", "G4", "AA8-N-015 independent QA workstation",
                                     "Inspect all 13 Master products and cross-product regressions on exact HEAD")
    else:
        state, gate, owner, action = ("WAIT_DESIGN_QA", "G2", "Design / AA8-N-015 QA workstation",
                                     "Compare PC/SP with approved Figma and verify each product at exact HEAD")
    return {
        "schema_version": "factory-gate-handoff-v2", "timestamp": at, "pr": pr,
        "pr_url": "https://github.com/2airadmin8/aa8-Robotic/pull/" + str(pr),
        "head_sha": sha, "scope": scope, "ci_outcomes": outcomes,
        "state": state, "blocking_gate": gate, "next_owner": owner,
        "next_action": action, "resume_from": "same PR #" + str(pr) + ", exact HEAD",
        "product_gates": [{
            "product_id": pid, "design": "HOLD", "independent_qa": "HOLD",
            "manufacturer_human_semantic_signoff":
                scope.get("pilot_fact_quality", {}).get(pid, {}).get(
                    "human_semantic_signoff",
                    "EXISTING_PUBLIC_PRODUCT_NOT_REATTESTED_IN_THIS_PR"),
            "business_e2e": "HOLD", "ceo": "HOLD"
        } for pid in scope["ids"]],
        "executor": {"developer_machine": "AA8-N-018", "qa_machine": "AA8-N-015",
                     "auto_wakeup": "NOT_CONNECTED", "auto_commit": False,
                     "independent_qa_trigger": ("CI_SEPARATE_QA_PENDING" if
                         scope.get("r3_regression_required") and
                         state in ("WAIT_UI_INDEPENDENT_QA", "WAIT_FACTORY_QA")
                         else "NOT_CONNECTED")},
        "release": "HOLD", "authorized": {"merge": False, "pages": False, "crm_write": False}
    }

# READY claim runs ONLY from trusted main in the original ci.yml, once the
# explicit AA8_FACTORY_READY_ENABLED repo variable is turned on. This parser
# does not invoke DeepSeek, open write tokens or make GitHub changes.
READY_TAG_RE = re.compile(
    r"<!-- AA8-HP-READY-V1\n"
    r"pr=(?P<pr>[0-9]+)\n"
    r"head=(?P<head>[a-f0-9]{40})\n"
    r"owner=(?P<owner>AA8-N-018|SES-sLLM)\n"
    r"task=(?P<task>[A-Z0-9][A-Z0-9_-]{3,63})\n"
    r"paths=(?P<paths>[a-zA-Z0-9_./,-]+)\n-->",
    re.ASCII)
LEASE_RE = re.compile(
    r"<!-- AA8-HP-READY-LEASE issue=(?P<issue>[0-9]+) "
    r"task=(?P<task>[A-Z0-9_-]+) "
    r"head=(?P<head>[0-9a-f]{40}) run=(?P<run>[0-9]+) "
    r"expires=(?P<expiry>[0-9TZ:-]+) -->")
READY_SAFE_PREFIXES = ("assets/css/", "assets/js/", "tests/", "includes/")
READY_BLOCKED = (
    "assets/js/analytics-events.js", "assets/js/contact-v2.js",
    "tests/fixtures/", ".github/", "data/", "secrets/")
CEO_USER_ID = 211299962
READY_DRAFTS = {198: "feat/hp-factory-b2-r1-preview-20261121",
                203: "fix/issue-200-ui-factory-governance-20261124"}
R3_TASKS = {200: ("HP-TOP-200", "assets/css/home-hero.css"),
            160: ("HP-CTA-160", "tests/test_product_factory.py")}  # verify only


def ready_scope(issue):
    body = (issue.get("body") or "").replace("\r\n", "\n")
    matches = list(READY_TAG_RE.finditer(body))
    check(len(matches) == 1 and body.count("<!-- AA8-HP-READY-V1") == 1,
          "READY issue needs one exact structured CEO scope")
    scope = matches[0].groupdict()
    check(scope["pr"] in {"198", "203"}, "READY unknown draft")
    return scope



def ready_preflight(event: dict, pr: dict, prior_comments: list[dict],
                    run_id: int, now: datetime, live_issue: dict) -> dict:
    """No writes: accept CEO-labelled, already-authorized exact-SHA task only.

    GitHub Actions must serialize all READY jobs with one global concurrency
    group and cancel-in-progress:false; a comment marker is not itself an
    atomic cross-run mutex. Refuse if any non-expired claim exists in the sole
    governance Issue #129. The execution writer is deliberately not enabled.
    """
    check(event.get("action")=="labeled"
          and event.get("repository",{}).get("full_name")=="2airadmin8/aa8-Robotic"
          and event.get("label",{}).get("name")=="READY",
          "READY event source is not the original repository/label")
    issue=event.get("issue") or {}
    actor=event.get("sender") or {}
    check(not issue.get("pull_request") and type(issue.get("number")) is int
          and issue["number"]!=129 and issue.get("state")=="open",
          "READY task must be an authorized standalone open issue, not #129")
    check(actor.get("id")==CEO_USER_ID and actor.get("login")=="2airadmin8"
          and issue.get("user",{}).get("id")==CEO_USER_ID,
          "READY task and label must originate from the verified CEO")
    check(isinstance(live_issue,dict)
          and live_issue.get("number")==issue["number"]
          and live_issue.get("state")=="open"
          and live_issue.get("user",{}).get("id")==CEO_USER_ID
          and live_issue.get("body")==issue.get("body")
          and "READY" in [
              label.get("name") for label in live_issue.get("labels",[])
              if isinstance(label,dict)],
          "READY issue live body/state/label changed after signed GitHub event")
    check(type(run_id) is int and run_id>0 and now.tzinfo is not None,
          "READY requires genuine run ID and timezone")
    scope=ready_scope(issue)
    target=int(scope["pr"])
    check(pr.get("number")==target and not pr.get("auto_merge")
          and pr.get("state")=="open" and pr.get("draft") is True
          and pr.get("base",{}).get("ref")=="main"
          and pr.get("head",{}).get("repo",{}).get("full_name")
              =="2airadmin8/aa8-Robotic"
          and pr.get("head",{}).get("sha")==scope["head"],
          "READY scope stale or does not match original Draft PR")
    if target == 203:
        check(R3_TASKS.get(issue["number"]) == (scope["task"], scope["paths"]),
              "READY unregistered R3 task or paths")
    check(pr.get("head",{}).get("ref")==READY_DRAFTS[target],
          "READY does not own the original protected draft branch")
    paths=scope["paths"].split(",")
    check(0<len(paths)<=5 and len(set(paths))==len(paths)
          and all(p and p.startswith(READY_SAFE_PREFIXES)
                  and not p.startswith(READY_BLOCKED)
                  and all(part not in ("", ".", "..") for part in p.split("/"))
                  and not p.endswith("/") and "\\" not in p
                  and Path(p).suffix in (".css",".js",".html",".py") for p in paths),
          "READY path list is unsafe or exceeds minimal allowed code scope")
    check(isinstance(prior_comments,list),"READY existing leases unreadable")
    for comment in prior_comments:
        for match in LEASE_RE.finditer(comment.get("body") or ""):
            check(not (match["issue"] == str(issue["number"]) and match["head"] == scope["head"]
                       and match["task"] == scope["task"] and target == 203),
                  "READY_ALREADY_CLAIMED: recover the original run, do not reclaim")
            expiry=datetime.fromisoformat(match.group("expiry").replace("Z","+00:00"))
            check(expiry<=now, "READY_LEASE_HELD: existing task has active owner/run lease")
    expires=(now+timedelta(minutes=45)).strftime("%Y-%m-%dT%H:%M:%SZ")
    marker=(f"<!-- AA8-HP-READY-LEASE issue={issue['number']} "
            f"task={scope['task']} head={scope['head']} run={run_id} "
            f"expires={expires} -->")
    return {"status":"READY_CLAIM_PREPARED_WRITER_HOLD",
            "source_issue":issue["number"],"pr":target,
            "verify_only":target == 203 and issue["number"] == 160,
            "task":scope["task"],"owner":scope["owner"],
            "head_sha":scope["head"],"allowed_paths":paths,
            "run_id":run_id,"lease_marker":marker,
            "lease_expiry_utc":expires,
            "deepseek":"NOT_RUN","auto_commit":False,
            "independent_qa":"NOT_RUN","release":"HOLD"}


def summary(data):
    return "\n".join([
        "## Factory Gate handoff v2",
        "",
        "PR: #" + str(data["pr"]) + " | exact SHA: " + data["head_sha"],
        "Scope: " + data["scope"]["work_scope"] + " | Products: " + ", ".join(data["scope"]["ids"]),
        "Pre-repair impact: " + str(data["scope"].get("affected_page_count", 0))
            + " pages | QG rules: " + ",".join(data["scope"].get("quality_rule_ids", [])),
        "Affected pages: " + ", ".join(data["scope"].get("affected_pages", [])),
        "State: " + data["state"] + " | Blocking: " + data["blocking_gate"],
        "Next owner: " + data["next_owner"],
        "Next: " + data["next_action"],
        "Release: HOLD | CI handoff: " + data["executor"]["independent_qa_trigger"]
        + " | AI writer: OFF. Acceptance requires a separate receipt.",
        "",
    ])

def verify_handoff(directory, head, pr, run, expected_scope, routes, independent=None):
    """Consumer in the existing separate job. Never accepts local or stale reports."""
    receipt = json.loads((directory / "gate-handoff.json").read_text("utf8"))
    check(re.fullmatch(r"[0-9a-f]{40}", head) and re.fullmatch(r"[1-9][0-9]*", run)
          and receipt.get("schema_version") == "factory-gate-handoff-v2"
          and receipt.get("head_sha") == head and receipt.get("pr") == pr
          and receipt.get("run_id") == run, "R3_IDENTITY_MISMATCH")
    scope = receipt["scope"]
    wanted = {"GLOBAL_FACTORY": "WAIT_FACTORY_QA", "UI_SHARED": "WAIT_UI_INDEPENDENT_QA",
              "HOME_PAGE": "WAIT_UI_INDEPENDENT_QA"}
    check(expected_scope in wanted and scope.get("work_scope") == expected_scope
          and receipt.get("state") == wanted[expected_scope] and not scope.get("ambiguous")
          and receipt.get("ci_outcomes") == dict.fromkeys(STEPS, "success")
          and receipt.get("release") == "HOLD"
          and receipt.get("authorized") == {"merge": False, "pages": False, "crm_write": False},
          "R3_HANDOFF_BLOCKED")
    check(scope.get("r3_regression_required") is True and scope.get("r3_regression_paths") == routes
          and len(routes) == len(set(routes.values())) == 92, "R3_PATH_SET_MISMATCH")
    jobs = [("build-and-verify", directory / "r3")]
    if independent is not None:
        jobs.append(("separate-technical-qa", independent))
    widths = (1440, 390, 360)
    for job, folder in jobs:
        for width in widths:
            rows = json.loads((folder / f"r3-{width}.json").read_text("utf8"))
            check(isinstance(rows, list) and len(rows) == len(routes), "R3_ROWS_INCOMPLETE")
            for (key, path), row in zip(routes.items(), rows):
                check(row.get("revision") == head and row.get("run") == run
                      and row.get("job") == job and row.get("width") == width
                      and row.get("id") == key and row.get("path") == path
                      and row.get("status") == 200 and row.get("h1") == 1
                      and row.get("title") and 0 <= row.get("overflow", 2) <= 1
                      and row.get("badImgs") == [] and row.get("issues") == []
                      and row.get("noindex") is (key.startswith("N") or key == "S014"),
                      f"R3_ROW_INVALID {job} {key} {width}")
    result = {"head": head, "pr": pr, "run": run, "scope": expected_scope, "widths": widths,
            "checks_per_job": len(routes)*len(widths), "jobs": [job for job, _ in jobs],
            "state": "TECHNICAL_QA_VERIFIED" if independent is not None else "HANDOFF_ACCEPTED",
            "release": "HOLD"}
    if pr == 203:
        result["tracking"] = {"governance": 129, "issue": 200, "from": "W07", "to": "W08",
                              "next": "HUMAN_REVIEW" if independent is not None else "RUN_INDEPENDENT_QA",
                              "W09": "HOLD", "writer": False}
    return result


def consume():
    p = argparse.ArgumentParser()
    p.add_argument("receipt", type=Path)
    p.add_argument("--pr", type=int, required=True)
    p.add_argument("--head", required=True)
    p.add_argument("--run", required=True)
    p.add_argument("--scope", required=True)
    p.add_argument("--independent", type=Path)
    args = p.parse_args(sys.argv[2:])
    routes = discover(ROOT, ["index.html"])["r3_regression_paths"]
    result = verify_handoff(args.receipt, args.head, args.pr, args.run, args.scope,
                            routes, args.independent)
    print(json.dumps(result, sort_keys=True))
    if args.independent is not None:
        (args.independent / "handoff-verification.json").write_text(
            json.dumps(result, indent=2) + chr(10), encoding="utf8")


def next_ready(verified, pr, issues, events, comments, run, now):
    """Read-only discovery after W08. Only the serialized trusted job can reserve."""
    check(pr.get("number") == verified["pr"] == 203 and pr["state"] == "open"
          and pr["draft"] is True and not pr.get("auto_merge")
          and pr["head"]["ref"] == READY_DRAFTS[203]
          and pr["head"]["repo"]["full_name"] == "2airadmin8/aa8-Robotic"
          and pr["base"]["ref"] == "main" and pr["head"]["sha"] == verified["head"]
          and verified["run"] == str(run) and verified["release"] == "HOLD"
          and verified["state"] == "TECHNICAL_QA_VERIFIED"
          and verified["jobs"] == ["build-and-verify", "separate-technical-qa"]
          and verified["checks_per_job"] == 276 and list(verified["widths"]) == [1440,390,360]
          and verified["tracking"] == {"governance":129, "issue":200, "from":"W07",
                                      "to":"W08", "next":"HUMAN_REVIEW",
                                      "W09":"HOLD", "writer":False},
          "READY previous receipt or live Draft mismatch")
    result = dict(state="WAIT_READY", previous_issue=200, pr=203, head=verified["head"],
                  run=run, claimed=False, auto_commit=False, release="HOLD", next_issue=None)
    # #160 is the only approved type of follow-up check in the R3 draft.
    candidates = [i for i in issues if i["number"] == 160 and not i.get("pull_request")]
    if not candidates:
        return result
    check(len(candidates) == 1, "READY duplicate candidate")
    issue = candidates[0]
    labels = [e for e in events if e.get("event") in ("labeled", "unlabeled")
              and (e.get("label") or {}).get("name") == "READY"]
    # A REST snapshot is not the original issue payload. Never turn it into a
    # signed action or authorize writes. Demand a fresh labeled event as well.
    if not labels or labels[-1]["event"] != "labeled" or not labels[-1].get("created_at") or (
            labels[-1]["created_at"] != issue.get("updated_at")):
        return dict(result, state="HOLD_REFRESH_READY")
    label = labels[-1]
    try:
        candidate = ready_preflight(
            dict(action=label["event"], label=label["label"], sender=label.get("actor"),
                 repository={"full_name":"2airadmin8/aa8-Robotic"}, issue=issue),
            pr, comments, run, now, issue)
    except ValueError as exc:
        code = str(exc).split(":")[0]
        return dict(result, state=code if code in ("READY_ALREADY_CLAIMED", "READY_LEASE_HELD")
                    else "HOLD_INVALID_SCOPE")
    return dict(result, state="ELIGIBLE_VERIFY_ONLY", next_issue=candidate["source_issue"])


def scan_ready():
    import subprocess
    parser = argparse.ArgumentParser()
    parser.add_argument("--head", required=True)
    parser.add_argument("--run", type=int, required=True)
    parser.add_argument("--scope", required=True)
    args = parser.parse_args(sys.argv[2:])
    evidence = Path("separate-qa-evidence")
    verified = verify_handoff(Path("incoming-factory"), args.head, 203, str(args.run),
                              args.scope, discover(ROOT, ["index.html"])["r3_regression_paths"],
                              evidence / "r3")

    def api(endpoint, pages=False):
        cmd = ["gh", "api"] + (["--paginate", "--slurp"] if pages else [])
        data = json.loads(subprocess.check_output(cmd + ["repos/2airadmin8/aa8-Robotic/" + endpoint]))
        return [item for page in data for item in page] if pages else data

    issues = api("issues?labels=READY&state=open&per_page=100", True)
    events = comments = []
    if any(i["number"] == 160 for i in issues):
        events = api("issues/160/events?per_page=100", True)
        comments = api("issues/129/comments?per_page=100", True)
        issues = [api("issues/160")]
    result = next_ready(verified, api("pulls/203"), issues, events, comments,
                        args.run, datetime.now(timezone.utc))
    output = json.dumps(result, sort_keys=True)
    (evidence / "ready-next.json").write_text(output + "\n", encoding="utf8")
    print(output)


def completed_r3_run(head, runs, jobs):
    """The trusted intake uses GitHub run metadata, never a PR-provided executable."""
    matches = [r for r in runs if r.get("head_sha") == head
               and r.get("event") == "pull_request" and r.get("head_branch") == READY_DRAFTS[203]
               and r.get("path") == ".github/workflows/ci.yml"
               and (r.get("head_repository") or {}).get("full_name") == "2airadmin8/aa8-Robotic"
               and any(p.get("number") == 203 for p in r.get("pull_requests", []))]
    check(matches, "READY no R3 run for the current head")
    latest = max(matches, key=lambda r:r["id"])
    check(latest["status"] == "completed" and latest["conclusion"] == "success",
          "READY latest R3 run has not passed")
    required = {"build-and-verify", "separate-technical-qa"}
    passed = {j["name"]:j for j in jobs if j.get("run_id") == latest["id"]
              and j.get("run_attempt") == latest["run_attempt"] and j.get("head_sha") == head
              and j.get("status") == "completed" and j.get("conclusion") == "success"}
    check(required <= passed.keys() and any(
        step.get("name") == "Recheck live R3 queue after independent QA (read only)"
        and step.get("conclusion") == "success" for step in passed["separate-technical-qa"]["steps"]),
        "READY separate R3 QA missing for current attempt")
    return latest["id"]


def trusted_r3_run(head):
    import subprocess
    def api(endpoint):
        return json.loads(subprocess.check_output(["gh","api","repos/2airadmin8/aa8-Robotic/"+endpoint]))
    check(re.fullmatch("[0-9a-f]{40}",head),"READY invalid head")
    runs=api("actions/workflows/ci.yml/runs?event=pull_request&head_sha="+head+"&per_page=100")["workflow_runs"]
    check(runs, "READY no completed CI")
    latest=max(r["id"] for r in runs if r["head_branch"] == READY_DRAFTS[203])
    return completed_r3_run(head,runs,api("actions/runs/"+str(latest)+"/jobs?per_page=100")["jobs"])


def ready_main(argv: list[str]) -> int:
    parser=argparse.ArgumentParser()
    parser.add_argument("--event",type=Path,required=True)
    parser.add_argument("--pr-file",type=Path,required=True)
    parser.add_argument("--issue-file",type=Path,required=True)
    parser.add_argument("--lease-comments",type=Path,required=True)
    parser.add_argument("--run-id",type=int,required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args(argv)
    try:
        event=json.loads(args.event.read_text("utf8"))
        pr=json.loads(args.pr_file.read_text("utf8"))
        issue=json.loads(args.issue_file.read_text("utf8"))
        comments=json.loads(args.lease_comments.read_text("utf8"))
        if comments and isinstance(comments[0],list):
            comments=[item for page in comments for item in page]
        result=ready_preflight(event,pr,comments,args.run_id,
                               datetime.now(timezone.utc),issue)
        if result["verify_only"]:
            result["previous_run"]=trusted_r3_run(result["head_sha"])
        args.out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",
                            encoding="utf8")
        print(json.dumps({"state":result["status"],"pr":result["pr"],"release":"HOLD"}))
        return 0
    except (OSError,ValueError,KeyError,TypeError,json.JSONDecodeError) as exc:
        print("READY_HOLD "+str(exc),file=sys.stderr)
        return 2


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--pr", type=int, required=True)
    a.add_argument("--head-sha", required=True)
    a.add_argument("--changed-paths", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True)
    a.add_argument("--root", type=Path, default=ROOT)
    for key in STEPS:
        a.add_argument("--" + key.replace("_", "-"), choices=sorted(OUTCOMES), required=True)
    opts = a.parse_args()
    changed = [x.strip() for x in opts.changed_paths.read_text(encoding="utf8").splitlines() if x.strip()]
    check(changed and len(changed) <= 1000, "Missing or excessive PR file list")
    scope = discover(opts.root.resolve(), changed)
    outcomes = {x: getattr(opts, x) for x in STEPS}
    result = route(opts.pr, opts.head_sha, outcomes, scope, datetime.now(timezone.utc).isoformat())
    import os
    result["run_id"] = os.environ.get("GITHUB_RUN_ID", "local")
    opts.out.mkdir(parents=True, exist_ok=True)
    (opts.out / "gate-handoff.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    (opts.out / "gate-handoff.md").write_text(summary(result), encoding="utf8")
    print(json.dumps({"state": result["state"], "product_count": len(scope["ids"]), "release": "HOLD"}))

if __name__ == "__main__":
    if sys.argv[1:2] == ["ready-preflight"]:
        sys.exit(ready_main(sys.argv[2:]))
    try:
        if sys.argv[1:2] == ["ready-target"]:
            print(ready_scope(json.loads(Path(sys.argv[2]).read_text("utf8"))["issue"])["pr"])
        elif sys.argv[1:2] == ["ready-next"]:
            scan_ready()
        elif sys.argv[1:2] == ["consume"]:
            consume()
        else:
            main()
    except (OSError, ValueError, KeyError, TypeError, AttributeError, json.JSONDecodeError) as exc:
        print("FAIL_CLOSED " + str(exc), file=sys.stderr)
        sys.exit(2)
