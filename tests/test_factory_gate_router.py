import sys
import tempfile
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
from factory_gate_router import discover, route, STEPS
SHA="fdbe59ac855b738276dd8841027a68fa29be938e"
class UniversalGateTest(unittest.TestCase):
 def outcomes(self,**kwargs):
  r={k:"success" for k in STEPS};r.update(kwargs);return r
 def test_same_run_exact_head_handoff_and_reject_replayed_or_partial_reports(self):
  import json
  from factory_gate_router import verify_handoff
  scope=discover(ROOT,["scripts/factory_gate_router.py"])
  routes=scope["r3_regression_paths"]
  original=route(203,SHA,self.outcomes(),scope,"date")
  original["run_id"]="123"
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)
   qa=root/"independent"
   gate=root/"gate-handoff.json"
   def verify():
    return verify_handoff(root,SHA,203,"123","GLOBAL_FACTORY",routes,qa)
   for folder,job in ((root/"r3","build-and-verify"),(qa,"separate-technical-qa")):
    folder.mkdir()
    for width in [1440,390,360]:
     rows=[dict(id=k,path=v,width=width,revision=SHA,run="123",job=job,
                title="sample",h1=1,status=200,issues=[],badImgs=[],overflow=0,
                noindex=k.startswith("N") or k=="S014") for k,v in routes.items()]
     target=folder/f"r3-{width}.json"
     target.write_text(json.dumps(rows))
   for change in [dict(pr=198),dict(head_sha="0"*40),dict(run_id="122"),
                  dict(state="RETURN_TO_DEV"),dict(ci_outcomes=self.outcomes(browser="skipped")),
                  dict(release="PASS"),dict(scope=dict(scope,r3_regression_paths={}))]:
    gate.write_text(json.dumps(dict(original,**change)))
    with self.assertRaises(ValueError):verify()
   gate.write_text(json.dumps(original))
   self.assertEqual(verify()["checks_per_job"],276)
   self.assertEqual(verify()["tracking"]["next"],"HUMAN_REVIEW")
   self.assertEqual(verify()["tracking"]["W09"],"HOLD")
   self.assertEqual(verify_handoff(root,SHA,203,"123","GLOBAL_FACTORY",routes)
                    ["tracking"]["next"],"RUN_INDEPENDENT_QA")
   self.assertEqual(verify()["release"],"HOLD")
   target.unlink()
   with self.assertRaises(FileNotFoundError):verify()
   for change in [dict(job="build-and-verify"),dict(revision="1"*40),dict(width=390),
                  dict(issues=["404"]),dict(overflow=2),dict(noindex=False),dict(id="S001")]:
    target.write_text(json.dumps(rows[:-1]+[dict(rows[-1],**change)]))
    with self.assertRaises(ValueError):verify()
   target.write_text(json.dumps(rows[:-1]))
   with self.assertRaises(ValueError):verify()
 def test_real_x2_fixture_maps_to_existing_pr(self):
  x=discover(ROOT,["tests/fixtures/x2-pilot/source-contract.json",".github/workflows/ci.yml"])
  self.assertEqual(x["ids"],["agibot-x2-series"])
  self.assertEqual(x["master_count"],13)
  self.assertEqual(x["work_scope"],"PRODUCT")
  g=route(173,SHA,self.outcomes(),x,"2026-11-09T00:00:00Z")
  self.assertEqual(g["state"],"WAIT_DESIGN_QA")
  self.assertEqual(g["release"],"HOLD")
  self.assertEqual(g["executor"]["auto_wakeup"],"NOT_CONNECTED")
 def test_existing_product_id_from_page(self):
  x=discover(ROOT,["products/unitree-g1.html"])
  self.assertIn("unitree-g1",x["ids"])
  self.assertEqual(x["work_scope"],"PRODUCT")
 def test_multiple_existing_products(self):
  x=discover(ROOT,["products/unitree-g1.html","products/agibot-g2.html"])
  self.assertEqual(x["ids"],["agibot-g2","unitree-g1"])
  self.assertEqual(x["work_scope"],"MULTI_PRODUCT")
 def test_governance_source_is_global_not_unmonitored(self):
  for path in ("scripts/factory_gate_router.py",
               "scripts/factory_autofix_policy.py",
               "scripts/deepseek_factory_autofix.py"):
   with self.subTest(path=path):
    scope=discover(ROOT,[path])
    self.assertEqual(scope["work_scope"],"GLOBAL_FACTORY")
    self.assertEqual(route(200,SHA,self.outcomes(),scope,"date")["state"],"WAIT_FACTORY_QA")
 def test_global_change_routes_all_master_to_qa_scope(self):
  x=discover(ROOT,["scripts/product_factory.py"])
  self.assertEqual(x["work_scope"],"GLOBAL_FACTORY")
  g=route(31,SHA,self.outcomes(),x,"date")
  self.assertEqual(g["state"],"WAIT_FACTORY_QA")
  self.assertIn("13",g["next_action"])
 def test_product_and_shared_factory_change_route_to_global_regression(self):
  x=discover(ROOT,["tests/fixtures/x2-pilot/product.json","scripts/product_factory.py"])
  self.assertEqual(x["ids"],["agibot-x2-series"])
  self.assertTrue(x["global_factory_change"])
  self.assertEqual(x["work_scope"],"GLOBAL_FACTORY")
  self.assertTrue(x["all_13_public_product_regression_required"])
  self.assertEqual(route(173,SHA,self.outcomes(),x,"date")["state"],"WAIT_FACTORY_QA")
 def test_shared_css_and_site_js_require_full_factory_qa(self):
  for path in ("assets/css/g1-factory-v1.css","assets/css/shared-layout.css","assets/js/site.js"):
   with self.subTest(path=path):
    x=discover(ROOT,[path])
    self.assertTrue(x["global_factory_change"])
    self.assertEqual(route(173,SHA,self.outcomes(),x,"date")["state"],"WAIT_FACTORY_QA")
 def test_a2_real_source_evidence_has_separate_human_hold(self):
  a=discover(ROOT,["tests/fixtures/a2-factory/product.json",
                   "scripts/product_factory.py"])
  self.assertEqual(a["work_scope"],"GLOBAL_FACTORY")
  self.assertEqual(a["master_count"],13)
  facts=a["pilot_fact_quality"]["unitree-a2"]
  self.assertEqual(facts["maker_rows"],37)
  self.assertEqual(facts["model_cells"],74)
  self.assertEqual(facts["independent_technical_semantic_review"],"PASS_REFERENCE_ONLY")
  self.assertEqual(facts["row_review_statuses"],["TRANSLATION_REVIEW_PENDING"])
  self.assertEqual(facts["human_semantic_signoff"],"NOT_ATTESTED")
  out=route(180,SHA,self.outcomes(),a,"date")
  self.assertEqual(out["state"],"WAIT_FACTORY_QA")
  self.assertEqual(out["product_gates"][0]["manufacturer_human_semantic_signoff"],"NOT_ATTESTED")
  self.assertEqual(out["release"],"HOLD")
  mixed=discover(ROOT,["tests/fixtures/a2-factory/product.json",
                       "products/unitree-g1-d.html","scripts/product_factory.py"])
  status={x["product_id"]:x["manufacturer_human_semantic_signoff"]
          for x in route(180,SHA,self.outcomes(),mixed,"date")["product_gates"]}
  self.assertEqual(status["unitree-a2"],"NOT_ATTESTED")
  self.assertEqual(status["unitree-g1-d"],"EXISTING_PUBLIC_PRODUCT_NOT_REATTESTED_IN_THIS_PR")
 def test_homepage_and_shared_ui_are_never_silently_skipped(self):
  examples=[
   (["index.html"],"HOME_PAGE"),
   (["assets/css/home-hero.css"],"HOME_PAGE"),
   (["assets/css/product-cards-v2.css"],"UI_SHARED"),
   (["assets/js/product-cards-v2.js","index.html"],"UI_SHARED"),
   (["tests/hub-pages-visual.spec.js"],"HOME_PAGE"),
  ]
  for changed,scope in examples:
   with self.subTest(changed=changed):
    s=discover(ROOT,changed)
    self.assertEqual(s["work_scope"],scope)
    self.assertTrue(s["home_ui_regression_required"])
    out=route(200,SHA,self.outcomes(),s,"date")
    self.assertEqual(out["state"],"WAIT_UI_INDEPENDENT_QA")
    self.assertEqual(out["blocking_gate"],"G2")
    self.assertEqual(out["release"],"HOLD")
  shared=discover(ROOT,["assets/css/product-cards-v2.css"])
  self.assertTrue(shared["all_13_public_product_regression_required"])
  self.assertEqual(route(200,SHA,self.outcomes(browser="skipped"),shared,"date")["state"],"HOLD_EVIDENCE")
  self.assertEqual(route(200,SHA,self.outcomes(browser="failure"),shared,"date")["state"],"RETURN_TO_DEV")
  self.assertIn("index.html",shared["affected_pages"])
  self.assertIn("products/unitree-g1.html",shared["affected_pages"])
  self.assertGreaterEqual(shared["affected_page_count"],13)
  self.assertEqual(len(shared["quality_rule_ids"]),8)
  home=discover(ROOT,["index.html"])
  self.assertEqual(home["affected_pages"],["index.html","products.html"])
  self.assertEqual(home["affected_page_count"],2)
 def test_ambiguous_product_master_or_global_source_cannot_become_ui_repair(self):
  self.assertEqual(discover(ROOT,["data/products.json","index.html"])["work_scope"],"INPUT_REQUIRED")
  self.assertEqual(discover(ROOT,["scripts/product_factory.py","index.html"])["work_scope"],"GLOBAL_FACTORY")
  self.assertEqual(discover(ROOT,["README.md"])["work_scope"],"NO_PRODUCT_SCOPE")
 def test_no_product_change_never_fabricates_agent(self):
  x=discover(ROOT,["README.md"])
  self.assertEqual(x["work_scope"],"NO_PRODUCT_SCOPE")
  self.assertEqual(route(5,SHA,self.outcomes(),x,"date")["state"],"NOT_APPLICABLE")
 def test_master_ambiguous_requires_input(self):
  x=discover(ROOT,["data/products.json"])
  g=route(7,SHA,self.outcomes(),x,"date")
  self.assertEqual(g["state"],"INPUT_REQUIRED")
  self.assertEqual(g["blocking_gate"],"G0")
 def test_failure_and_skip_fail_closed(self):
  x=discover(ROOT,["products/unitree-g1.html"])
  self.assertEqual(route(18,SHA,self.outcomes(browser="failure"),x,"date")["state"],"RETURN_TO_DEV")
  self.assertEqual(route(18,SHA,self.outcomes(browser="skipped"),x,"date")["state"],"HOLD_EVIDENCE")
 def test_pr_sha_and_paths_must_be_valid(self):
  x=discover(ROOT,["products/unitree-g1.html"])
  with self.assertRaises(ValueError): route(3,"not-sha",self.outcomes(),x,"date")
  with self.assertRaises(ValueError): discover(ROOT,["../secret"])
  with self.assertRaises(ValueError): route(3,SHA,{"regression":"success"},x,"date")



class TrustedReadyLeaseTests(unittest.TestCase):
 """Synthetic negative/positive parser fixtures; NEVER a live task or worker."""
 def setUp(self):
  from datetime import datetime,timezone
  self.now=datetime(2026,11,22,12,0,tzinfo=timezone.utc)
  self.sha="7e270dc6b4b9d922ccee7e561535b1e83b65d071"
  self.pr={"number":198,"draft":True,"state":"open","base":{"ref":"main"},
    "head":{"sha":self.sha,"ref":"feat/hp-factory-b2-r1-preview-20261121",
            "repo":{"full_name":"2airadmin8/aa8-Robotic"}}}
  self.event={"action":"labeled","repository":{"full_name":"2airadmin8/aa8-Robotic"},
    "label":{"name":"READY"},"sender":{"login":"2airadmin8","id":211299962},
    "issue":{"number":400,"state":"open",
      "user":{"login":"2airadmin8","id":211299962},
      "body":("Authorized isolated task\n"
              "<!-- AA8-HP-READY-V1\n"
              "pr=198\nhead="+self.sha+"\nowner=AA8-N-018\n"
              "task=HP-C11-SAFE\npaths=assets/css/site.css,tests/hp-shared-governance.spec.js\n"
              "-->")}}
 def claim(self,comments=None):
  from factory_gate_router import ready_preflight
  return ready_preflight(self.event,self.pr,comments or [],1212001,self.now,
                         {**self.event["issue"],"labels":[{"name":"READY"}]})
 def test_cli_receipt_is_consumable_by_the_existing_job(self):
  import json,subprocess
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)
   cmd=[sys.executable,str(ROOT/"scripts/factory_gate_router.py"),"ready-preflight",
        "--run-id","12345","--out",str(root/"result.json")]
   for key,data in [("event",self.event),("pr-file",self.pr),
                    ("issue-file",dict(self.event["issue"],labels=[{"name":"READY"}])),
                    ("lease-comments",[[]])]:
    target=root/key
    target.write_text(json.dumps(data),encoding="utf8")
    cmd.extend(["--"+key,str(target)])
   subprocess.run(cmd,capture_output=True,check=True)
   with (root/"result.json").open(encoding="utf8") as f:
    result=json.load(f)
   self.assertIn("run=12345",result["lease_marker"])
   self.assertFalse(result["auto_commit"])
   self.assertEqual(result["release"],"HOLD")

 def test_eligible_ceo_only_prepares_read_only_claim(self):
  result=self.claim()
  self.assertEqual(result["status"],"READY_CLAIM_PREPARED_WRITER_HOLD")
  self.assertEqual(result["owner"],"AA8-N-018")
  self.assertFalse(result["auto_commit"])
  self.assertEqual(result["deepseek"],"NOT_RUN")
  self.assertIn("run=1212001",result["lease_marker"])
  self.assertEqual(len(result["allowed_paths"]),2)
 def test_parallel_runner_rejected_against_active_governance_lease(self):
  marker=self.claim()["lease_marker"]
  with self.assertRaisesRegex(ValueError,"READY_LEASE_HELD"):
   self.claim([{"body":marker,"user":{"login":"github-actions[bot]"}}])
 def test_stale_sha_ceo_identity_unsafe_paths_duplicate_or_wrong_issue_rejected(self):
  import copy
  from factory_gate_router import ready_preflight
  actions=[
   lambda e,p:e["label"].update({"name":"READY_IGNORED"}),
   lambda e,p:e["sender"].update({"id":25}),
   lambda e,p:e["issue"]["user"].update({"id":25}),
   lambda e,p:e["issue"].update({"number":129}),
   lambda e,p:p["head"].update({"sha":"f"*40}),
   lambda e,p:e["issue"].update({"body":e["issue"]["body"].replace("assets/css/site.css","data/products.json")}),
   lambda e,p:e["issue"].update({"body":e["issue"]["body"].replace("assets/css/site.css","scripts/deepseek_factory_autofix.py")}),
   lambda e,p:e["issue"].update({"body":e["issue"]["body"]+"\n"+e["issue"]["body"]}),
  ]
  for mutate in actions:
   with self.subTest(mutate=mutate.__code__.co_firstlineno):
    event,pr=copy.deepcopy(self.event),copy.deepcopy(self.pr)
    mutate(event,pr)
    with self.assertRaises(ValueError):
     ready_preflight(event,pr,[],1212001,self.now,
                     {**event["issue"],"labels":[{"name":"READY"}]})
 def test_expired_claim_can_be_reviewed_only_after_lease_expiry(self):
  from datetime import timedelta
  from factory_gate_router import ready_preflight
  old=self.claim()["lease_marker"]
  past=old.replace("expires=2026-11-22T12:45:00Z","expires=2026-11-22T11:00:00Z")
  result=ready_preflight(self.event,self.pr,[{"body":past}],1212002,self.now,
    {**self.event["issue"],"labels":[{"name":"READY"}]})
  self.assertEqual(result["run_id"],1212002)
 def test_live_issue_changed_or_unlabeled_refuses_claim(self):
  from factory_gate_router import ready_preflight
  for changes in ({"body":"mutated by non-CEO"},
                  {"labels":[]},{"state":"closed"}):
   with self.subTest(changes=changes):
    live={**self.event["issue"],"labels":[{"name":"READY"}],**changes}
    with self.assertRaisesRegex(ValueError,"live body/state/label"):
     ready_preflight(self.event,self.pr,[],1212001,self.now,live)
 def test_r3_next_issue_requires_independent_receipt_and_non_replayed_live_scope(self):
  from factory_gate_router import next_ready, READY_DRAFTS
  from datetime import timedelta
  self.pr.update(number=203)
  self.pr["head"].update(ref=READY_DRAFTS[203])
  issue=self.event["issue"]
  issue.update(number=160,labels=[{"name":"READY"}],updated_at="2026-11-22T11:00:00Z",
    body=("<!-- AA8-HP-READY-V1\npr=203\nhead="+self.sha+"\nowner=AA8-N-018\n"
          "task=HP-CTA-160\npaths=tests/test_product_factory.py\n-->").replace("\n","\r\n"))
  label=dict(event="labeled",actor=self.event["sender"],created_at=issue["updated_at"],label={"name":"READY"})
  receipt=dict(pr=203,head=self.sha,run="123",state="TECHNICAL_QA_VERIFIED",release="HOLD",
    jobs=["build-and-verify","separate-technical-qa"],widths=[1440,390,360],checks_per_job=276,
    tracking=dict(governance=129,issue=200,W09="HOLD",writer=False,to="W08",next="HUMAN_REVIEW",**{"from":"W07"}))
  def scan(rows=[issue],events=[label],leases=[],proof=receipt):
   return next_ready(proof,self.pr,rows,events,leases,123,self.now)
  self.assertEqual(scan([])["state"],"WAIT_READY")
  self.assertEqual(scan([dict(issue,number=200)])["state"],"WAIT_READY")
  self.assertEqual(scan()["next_issue"],160)
  self.assertFalse(scan()["claimed"])
  self.assertEqual(scan(events=[])["state"],"HOLD_REFRESH_READY")
  self.assertEqual(scan(events=[label,dict(label,event="unlabeled")])["state"],"HOLD_REFRESH_READY")
  self.assertEqual(scan(events=[dict(label,actor={"id":1})])["state"],"HOLD_INVALID_SCOPE")
  self.assertEqual(scan([dict(issue,body=issue["body"].replace(self.sha,"9"*40))])["state"],"HOLD_INVALID_SCOPE")
  for change in [dict(run="124"),dict(jobs=["build-and-verify"]),dict(head="b"*40),
                 dict(state="HANDOFF_ACCEPTED"),dict(checks_per_job=275),dict(release="GO")]:
   with self.assertRaises(ValueError):scan(proof=dict(receipt,**change))
  proposal=self.claim()
  self.assertTrue(proposal["verify_only"])
  self.assertFalse(proposal["auto_commit"])
  marker=proposal["lease_marker"]
  self.assertEqual(scan(leases=[dict(body=marker.replace("issue=160","issue=200"))])["state"],"READY_LEASE_HELD")
  self.now+=timedelta(hours=2)
  self.assertEqual(scan(leases=[dict(body=marker)])["state"],"READY_ALREADY_CLAIMED")
  issue["body"]=issue["body"].replace("tests/test_product_factory.py","assets/css/site.css")
  with self.assertRaises(ValueError):self.claim()
 def test_r3_trusted_claim_checks_latest_ci_and_fresh_job_attempt(self):
  from factory_gate_router import completed_r3_run,READY_DRAFTS
  run=dict(head_sha=self.sha,head_branch=READY_DRAFTS[203],event="pull_request",id=123,
           path=".github/workflows/ci.yml",head_repository=self.pr["head"]["repo"],
           pull_requests=[{"number":203}],status="completed",conclusion="success",run_attempt=1)
  jobs=[dict(run_id=123,run_attempt=1,head_sha=self.sha,status="completed",conclusion="success",
             name=name,steps=[dict(name="Recheck live R3 queue after independent QA (read only)",
                                   conclusion="success")]) for name in ["build-and-verify","separate-technical-qa"]]
  self.assertEqual(completed_r3_run(self.sha,[run],jobs),123)
  for more,bad in [([dict(run,id=124,conclusion="failure")],jobs),
                   ([],jobs[:1]),([],[jobs[0],dict(jobs[1],steps=[])]),
                   ([],[jobs[0],dict(jobs[1],run_attempt=2)])]:
   with self.assertRaises(ValueError):completed_r3_run(self.sha,[run]+more,bad)
 def test_workflow_bootstrap_is_separate_and_default_off(self):
  text=(ROOT/".github/workflows/ci.yml").read_text("utf8")
  if "factory-ready-wakeup:" not in text:
   # Original protected main must remain unchanged until exact bootstrap.
   self.assertNotIn("  issues:\n    types: [labeled]",text)
   return
  self.assertIn("issues:",text)
  self.assertIn("types: [labeled]",text)
  self.assertIn("AA8_FACTORY_READY_ENABLED == 'true'",text)
  self.assertIn("factory-ready-wakeup:",text)
  self.assertIn("cancel-in-progress: false",text)
  self.assertNotIn("gh workflow run ci.yml",text.split("  factory-ready-wakeup:",1)[1].split("  # POLICY-TRUSTED",1)[0])

if __name__=="__main__":unittest.main()
