"""Real isolated Git apply/commit regression; deterministic stub, NOT a successful AI call."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from factory_autofix_policy import validate_patch,attempt_count,preflight

def git(root,*args):
 p=subprocess.run(['git','-C',str(root),*args],capture_output=True,text=True,encoding='utf8')
 if p.returncode:
  raise AssertionError('git failed '+repr(args)+' stdout='+p.stdout[-350:]+' stderr='+p.stderr[-350:])
 return p.stdout.strip()
class TestIsolatedAutofixGit(unittest.TestCase):
 def test_failed_test_then_validated_patch_then_local_commit(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)
   (root/'scripts').mkdir()
   (root/'tests').mkdir()
   src=root/'scripts/math_engine.py'
   src.write_bytes(b'def add(a,b):\n    return a-b\n')
   (root/'tests/test_math_engine.py').write_text(
     'import unittest\nfrom scripts.math_engine import add\n'
     'class TestMath(unittest.TestCase):\n'
     ' def test_add(self): self.assertEqual(add(2,3),5)\n',encoding='utf8')
   git(root,'init','-q')
   git(root,'config','core.autocrlf','false')
   git(root,'add','scripts/math_engine.py','tests/test_math_engine.py')
   git(root,'-c','user.name=AA8-QA','-c','user.email=qa@example.invalid',
       'commit','-qm','isolated failing baseline')
   before=subprocess.run([sys.executable,'-B','-m','unittest','discover','-s','tests','-p','test_*.py','-q'],
                         cwd=root,capture_output=True,text=True)
   self.assertNotEqual(before.returncode,0)
   self.assertIn('-1 != 5',before.stderr)
   # Deterministic repair stub verifies orchestration only; no AI success is implied.
   src.write_bytes(b'def add(a,b):\n    return a+b\n')
   patch=subprocess.check_output(['git','-C',str(root),'diff','--binary','HEAD'])
   guard=validate_patch(patch)
   self.assertEqual(guard['files'],['scripts/math_engine.py'])
   git(root,'restore','--','scripts/math_engine.py')
   patchfile=root/'validated-fix.patch'
   patchfile.write_bytes(patch)
   git(root,'apply','--check',str(patchfile))
   git(root,'apply','--index',str(patchfile))
   after=subprocess.run([sys.executable,'-B','-m','unittest','discover','-s','tests','-p','test_*.py','-q'],
                        cwd=root,capture_output=True,text=True)
   self.assertEqual(after.returncode,0,after.stderr)
   git(root,'diff','--cached','--check')
   git(root,'-c','user.name=AA8-QA','-c','user.email=qa@example.invalid','commit',
       '-qm','isolated bounded repair','-m','AA8-AUTOFIX-ATTEMPT: 1')
   self.assertEqual(attempt_count(git(root,'log','-n','30','--format=%B')),1)
   p=preflight(pr=173,sha='403020c3c82e3e493ef19b8165231df2249cbaec',
               branch='feat/x2-series-factory-pilot-20261109',
               actor='2airadmin8',scope='PRODUCT',repo='2airadmin8/aa8-Robotic',
               history=git(root,'log','-n','30','--format=%B'))
   self.assertEqual(p['attempt'],2)
 def test_r3_css_repair_resubmission_and_restart_on_isolated_origin(self):
  from factory_gate_router import READY_DRAFTS
  branch=READY_DRAFTS[203]
  path="assets/css/home-hero.css"
  good=(ROOT/path).read_bytes().replace(b"\r\n",b"\n")
  token=b"padding-inline-end:64px;column-gap:8px"
  self.assertEqual(good.count(token),1)
  with tempfile.TemporaryDirectory() as tmp:
   origin=Path(tmp)/"origin.git"
   root=Path(tmp)/"checkout"
   git(tmp,"init","-q","--bare",str(origin))
   git(tmp,"init","-q","-b",branch,str(root))
   git(root,"config","core.autocrlf","false")
   git(root,"config","user.name","AA8-QA")
   git(root,"config","user.email","qa@example.invalid")
   git(root,"remote","add","origin",str(origin))
   src=root/path
   src.parent.mkdir(parents=True)
   src.write_bytes(good.replace(token,b"padding-inline-end:0;column-gap:8px"))
   git(root,"add","--",path)
   git(root,"commit","-qm","isolated R3 failing CSS fixture")
   git(root,"push","-q","origin","HEAD:refs/heads/"+branch)
   before=git(root,"rev-parse","HEAD")
   self.assertNotIn(token,src.read_bytes())
   request=preflight(pr=203,sha=before,branch=branch,actor="github-actions[bot]",
                     scope="UI_SHARED",history="",repo="2airadmin8/aa8-Robotic")
   src.write_bytes(good)
   patch=subprocess.check_output(["git","-C",str(root),"diff","--no-ext-diff","--",path])
   self.assertEqual(validate_patch(patch,scope=request["scope"])["files"],[path])
   git(root,"restore","--",path)
   (Path(tmp)/"fix.patch").write_bytes(patch)
   git(root,"apply","--check",str(Path(tmp)/"fix.patch"))
   git(root,"apply","--index",str(Path(tmp)/"fix.patch"))
   self.assertEqual(src.read_bytes(),good)
   git(root,"diff","--cached","--check")
   git(root,"commit","-qm","isolated R3 repair","-m","AA8-AUTOFIX-ATTEMPT: 1")
   self.assertEqual(git(origin,"rev-parse","refs/heads/"+branch),before)
   git(root,"push","-q","origin","HEAD:refs/heads/"+branch)
   # Lose the original checkout. Resume using only the remote ref and trailers.
   resume=Path(tmp)/"resume"
   git(tmp,"-c","core.autocrlf=false","clone","-q","--no-local","-b",branch,str(origin),str(resume))
   self.assertEqual(git(resume,"rev-parse","HEAD^"),before)
   self.assertEqual((resume/path).read_bytes(),good)
   self.assertEqual(attempt_count(git(resume,"log","--format=%B")),1)
   self.assertEqual(git(resume,"rev-list","--count",before+"..HEAD"),"1")
   with self.assertRaises(ValueError):
    attempt_count("AA8-AUTOFIX-ATTEMPT: 1\nAA8-AUTOFIX-ATTEMPT: 1")
 def test_malicious_pages_patch_is_blocked(self):
  bad=(b'diff --git a/.github/workflows/pages.yml b/.github/workflows/pages.yml\n'
       b'--- a/.github/workflows/pages.yml\n+++ b/.github/workflows/pages.yml\n'
       b'@@ -1 +1 @@\n-on: workflow_dispatch\n+on: push\n')
  with self.assertRaises(ValueError):
   validate_patch(bad)
if __name__=='__main__':unittest.main()
