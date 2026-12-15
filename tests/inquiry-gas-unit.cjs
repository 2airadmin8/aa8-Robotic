const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync('ops/inquiry-api/Code.gs', 'utf8');
const cases = [[false,false,'NOTIFIED'],[true,false,'FAILED'],[false,true,'FAILED'],[true,true,'FAILED']];
for (const [failInternal,failCustomer,expected] of cases) {
  const calls = [], row = [];
  const sheet = {
    getLastRow:()=>row.length ? 2 : 1,
    appendRow:(r)=>row.push(r),
    getRange:(r,c,n)=>({getValues:()=>c===27?row.map(x=>[x[26]]):row.map(x=>[x[0]]),getValue:()=>row[0][c-1],setValue:(v)=>{row[0][c-1]=v;}})
  };
  const context = {console:{error:()=>{}},Date,JSON,String,Error,
    LockService:{getScriptLock:()=>({waitLock:()=>{},releaseLock:()=>{}})},
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet})},
    Utilities:{formatDate:()=> '20261021-000000',getUuid:()=> '12345678-abc'},
    MailApp:{sendEmail:({to})=>{calls.push(to);if(to==='airobot@robotics.air-admin8.co.jp'&&failInternal)throw Error('internal');if(to==='qa@example.com'&&failCustomer)throw Error('customer');}},
    HtmlService:{XFrameOptionsMode:{ALLOWALL:'ALLOWALL'},createHtmlOutput:html=>({setXFrameOptionsMode:mode=>{assert.equal(mode,'ALLOWALL');return html;}})}
  };
  vm.createContext(context);vm.runInContext(src,context);
  const p={category:'製品比較・選定',organization:'AA8 QA',name:'QA',email:'qa@example.com',use_case:'test',submission_token:'tok1',response_token:'resp1'};
  const first=context.doPost({parameter:p});
  assert.match(first,/"ok":true/);
  assert.equal(row[0][24],expected);
  assert.deepEqual(calls,['airobot@robotics.air-admin8.co.jp','qa@example.com']);
  context.doPost({parameter:p});
  assert.equal(row.length,1);assert.equal(calls.length,2);
  console.log('PASS mail isolation:',failInternal,failCustomer,'status:',expected);
}

const sent = [];
const gas = vm.createContext({ MailApp: {sendEmail: mail => sent.push(mail)} });
vm.runInContext(src, gas);
const expected = ['希望台数：2台','大容量バッテリー × 4本','MID-360 LiDAR × 2台','ロボットアーム D1 × 1台'];
const note = items => ['非公開の補足','希望台数：2台','','【Go2 追加オプション】',...items,'【以上】'].join('\r\n');
const go2 = {name:'QA',email:'qa@example.test',category:'導入条件整理',product:'Unitree Go2 R&D Plus',message:note(expected.slice(1))};
gas.sendCustomerAcknowledgement_('INQ-TEST-0001',go2);
assert.equal(sent.length,1);
for(const line of [go2.product,...expected]) assert.ok(sent[0].body.includes(line),line);
assert.ok(!sent[0].body.includes('非公開の補足'));
const catalog = fs.readFileSync('assets/js/go2-accessories.js','utf8');
const items = [...catalog.matchAll(/\['(\w\w)','([^']+)','[^']+','([^']+)'/g)]
  .map(([,id,name,unit],i)=>name+(id==='fc'?'（レンタル相談）':'')+' × '+(i+1)+unit);
assert.equal(items.length,22);
const check = overrides=>Array.from(gas.go2OrderLines_({...go2,...overrides}));
assert.deepEqual(check({message:note(items)}),[expected[0],...items]);
assert.deepEqual(check({product:'Unitree G1'}),[]);
for (const invalid of ['URL https://example.test × 1台','大容量バッテリー × 4台','MID-360 LiDAR × 10000台','MID-360 LiDAR × 0台']) {
  assert.deepEqual(check({message:note([invalid])}),[expected[0]]);
}
console.log('PASS Go2 receipt, catalogue coverage and free-text exclusions');
