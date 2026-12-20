import unittest
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit,parse_qs
ROOT=Path(__file__).resolve().parents[1]
class H(HTMLParser):
 def __init__(self):super().__init__();self.anchors=[];self.ids=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if "id" in a:self.ids.append(a["id"])
  if tag=="a":self.anchors.append(a)
class Go2ResearchGuidance(unittest.TestCase):
 def setUp(self):
  self.html=(ROOT/"products/unitree-go2.html").read_text(encoding="utf-8")
  self.a=H();self.a.feed(self.html)
 def test_one_accessible_model_guidance_section(self):
  self.assertEqual(self.a.ids.count("models"),1)
  self.assertEqual(self.a.ids.count("go2-model-heading"),1)
  self.assertIn('aria-labelledby="go2-model-heading"',self.html)
  self.assertEqual(self.html.count('scope="row"'),23)
  for name in ("AIR","PRO","R&amp;D"):
   self.assertEqual(self.html.count('<option>Unitree Go2 '+name+'</option>'),1)
   self.assertIn('<strong>'+name+'</strong><br>二次開発'+('可' if name=='R&amp;D' else '不可'),self.html)
  self.assertNotIn('<option>Unitree Go2 R&amp;D Plus',self.html)
  self.assertNotIn('<strong>R&amp;D Plus</strong>',self.html)
  self.assertEqual(self.html.count('class="model-name"'),3)
  for old in ("Go2 EDU","Go2%20EDU","Go2+EDU","TechShare"):
   self.assertNotIn(old,self.html)
 def test_sales_model_queries_distinct_and_encoded(self):
  links=[a for a in self.a.anchors if "data-product-cta" in a]
  self.assertEqual(len(links),4)
  intents=set()
  for a in links:
   u=urlsplit(a["href"])
   self.assertEqual(u.path,"/contact.html")
   self.assertNotIn("target",a)
   q=parse_qs(u.query)
   self.assertEqual(q["product"],["Unitree Go2"])
   self.assertEqual(q["maker"],["Unitree"])
   self.assertEqual(q["product_id"],["unitree-go2-edu"])
   intents.add(q["request_type"][0])
  self.assertEqual(intents,{"quote","technical-review","catalog","poc"})
 def test_external_resources_open_separately(self):
  for url in ("https://www.unitree.com/go2/","https://github.com/unitreerobotics/unitree_sdk2","https://github.com/unitreerobotics/unitree_ros2"):
   refs=[a for a in self.a.anchors if a.get("href")==url]
   self.assertEqual(len(refs),1)
   self.assertEqual(refs[0].get("target"),"_blank")
   self.assertTrue({"noopener","noreferrer"}.issubset(refs[0]["rel"].split()))
   self.assertIn("新しいタブ",refs[0]["aria-label"])
 def test_original_edu_contract_and_no_unapproved_pdf(self):
  self.assertIn('data-product-id="unitree-go2-edu"',self.html)
  self.assertNotIn('download=',self.html)
  self.assertNotIn('data-document-type="product-catalog"',self.html)

 def test_rd_plus_only_as_separate_inquiry(self):
  links=[a for a in self.a.anchors if a.get("class")=="go2-plus"]
  self.assertEqual(len(links),1)
  self.assertIn("hidden",links[0])
  url=urlsplit(links[0]["href"])
  self.assertEqual(url.path,"/contact.html")
  self.assertEqual(parse_qs(url.query),dict(product=["Unitree Go2 R&D Plus"],maker=["Unitree"],theme=["research"]))
