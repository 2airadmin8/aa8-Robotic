// Go2 Japan. Stable URL codes identify inquiry lines, not orderable SKUs or price commitments.
(() => {
  'use strict';
  const slot = document.querySelector('[data-go2-options]');
  if (!slot) return;
  const form = slot.closest('[data-contact-form]');
  const product = form ? form.elements.product : document.getElementById('configuration');
  const params = new URLSearchParams(location.search);
  const isGo2 = name => /^Unitree Go2(?: AIR| PRO| R&D(?: Plus)?)?$/.test(name);
  const stripParts = value => value.replace(/(?:\n\n)?【Go2 追加オプション】\n[\s\S]*?\n【以上】/g,'').trimEnd();
  if (form) {
    // The site's contact draft is shared by all products. Do not import a
    // previous Go2 configuration into a different product's inquiry.
    const note=form.elements.message;
    if (!params.get('message') && note.value.includes('【Go2 追加オプション】')) {
      let previous;
      try { previous=JSON.parse(localStorage.getItem('airadmin8-contact-draft-v1'))?.values?.product } catch {}
      if (!isGo2(product.value) || previous!==product.value) {
        note.value=stripParts(note.value).replace(/^(?:見積もりと納期を教えてください。|実証実験について相談したいです。|開発環境について相談したいです。|モデルの比較資料を希望します。|導入について相談したいです。|R&D Plusの構成と見積もりについて相談したいです。)(?:\n機種選びも相談したいです。)?(?:\n希望台数：\d+台)?(?:\n相談項目：[^\n]*)?(?:\n|$)/,'').trimStart();
      }
    }
    if (!isGo2(product.value)) return;
  }

  // Each record follows the order of the supplier's two accessory lists.
  const catalog = [
    ['rc','ハンドコントローラー','手元で機体を操作','個','remote remote-detail'],
    ['fc','複数台制御用コントローラー','レンタルのご相談','台','fleet'],
    ['bs','標準バッテリー','8,000 mAh','本','standard-battery'],
    ['bl','大容量バッテリー','15,000 mAh','本','extended-battery'],
    ['cs','標準充電器','3.5 A','台','charger'],
    ['cf','急速充電器','9 A','台','fast-charger'],
    ['ft','交換用足先','左右1組','組','feet'],
    ['st','充電ステーション','急速充電アダプター付き','台','dock'],
    ['c4','拡張ドック（40 TOPS）','演算ユニット','台','compute'],
    ['c1','拡張ドック（100 TOPS）','演算ユニット','台','compute'],
    ['gm','GO-M8010-6','関節モーター','個','motor'],
    ['mb','胴体用モーター','交換部品・モーター共通参考写真','個','joint'],
    ['ml','下腿用モーター','交換部品・モーター共通参考写真','個','joint'],
    ['mu','大腿用モーター','交換部品・モーター共通参考写真','個','joint'],
    ['sf','機体支持スタンド（小）','開発・動作確認用','台','stand'],
    ['mi','MID-360 LiDAR','保護フレーム付き','台','mid360'],
    ['xt','XT16 LiDAR','保護フレーム付き','台','xt16'],
    ['d1','ロボットアーム D1','サーボ式アーム・グリッパー付き','台','d1'],
    ['dc','画面付きコントローラー（デュアルカメラ）','カメラ2基付き','セット','display camera'],
    ['lt','画面付きコントローラー（照明・放送・警告灯）','デュアルカメラ＋3機能一体型ユニット','セット','display-plus light'],
    ['th','画面付きコントローラー（可視光・赤外線）','デュアルカメラ＋ジンバルカメラ','セット','display-plus thermal'],
    ['gs','ガス検知センサー','検知対象についてはご相談ください','台','gas']
  ].map(([id,name,detail,unit,pictures],i)=>({id,name,detail,unit,pictures:pictures.split(' '),group:i<15?0:1}));
  const groups = ['本体・周辺機器','機能拡張','選択中'];
  const count = document.getElementById('quantity');
  const robotCount = () => count && count.validity.valid && count.value ? count.valueAsNumber : 0;
  const included = item => item.id==='rc' && product.value==='Unitree Go2 R&D';
  const path = '/assets/img/products/unitree/go2/options/';
  const MAX = 9999;
  const encode = entries => catalog.filter(i=>entries[i.id] && !included(i))
    .map(i=>i.id+'.'+entries[i.id].qty+(entries[i.id].each?'e':'')).join(',');
  function decode(value) {
    const entries = {};
    for(const token of (typeof value==='string'?value:'').slice(0,400).split(',')){
      const match=/^([a-z0-9]{2})\.([1-9][0-9]{0,3})(e?)$/.exec(token);
      if (!match) continue;
      const item=catalog.find(i=>i.id===match[1]);
      if(item && !included(item)) entries[item.id]={qty:Number(match[2]),each:!!match[3] && !form};
    }
    return entries;
  }
  const selected = entries => catalog.filter(i=>entries[i.id] && !included(i));
  const line = (item,entries) => item.name+(item.id==='fc'?'（レンタル相談）':'')+' × '+entries[item.id].qty+item.unit;
  let saved={}, working={}, group=0;
  const modal = document.createElement('dialog');
  modal.className='go2-picker';
  modal.setAttribute('aria-labelledby','go2-picker-title');
  modal.innerHTML=`
    <div class="go2-inner">
      <div class="go2-top"><div><h2 id="go2-picker-title">オプションを選ぶ</h2>
      <p class="go2-model"></p></div><button type="button" class="go2-x" aria-label="閉じる">×</button></div>
      <div class="go2-tabs" role="group" aria-label="オプションの分類">
      ${groups.map((g,i)=>`<button type="button" data-group="${i}" aria-pressed="false">${g} <span></span></button>`).join('')}</div>
      <div class="go2-scroll" tabindex="0" role="region" aria-label="オプション一覧">
        <p class="go2-instruction">同梱分を除いた注文全体の追加数を入力してください。機体の版ごとに適合確認が必要です。</p>
        <div class="go2-grid"></div>
        <p class="go2-empty" hidden>まだ選択されていません。</p>
      </div>
      <div class="go2-bottom"><button type="button" class="go2-clear">すべて解除</button>
      <button type="button" class="go2-apply"></button></div>
    </div>`;
  const zoom=document.createElement('dialog');
  zoom.className='go2-picture';
  zoom.setAttribute('aria-label','オプションの拡大写真');
  zoom.innerHTML='<button type="button" class="go2-x" aria-label="拡大写真を閉じる">×</button><img alt=""><p></p>';
  document.body.append(modal,zoom);
  const $ = s => modal.querySelector(s);
  const tabs = Array.from(modal.querySelectorAll('[data-group]'));
  const grid = $('.go2-grid');
  const open = slot.querySelector('.go2-open');
  const summary = slot.querySelector('.go2-summary');
  slot.hidden=false;
  function renderSummary(){
    const items=selected(saved);
    open.querySelector('span').textContent=items.length?'オプションを変更（'+items.length+'種類）':'オプションを選ぶ';
    summary.replaceChildren();
    if(!items.length){
      summary.textContent=product.value==='Unitree Go2 R&D'?'ハンドコントローラーは標準付属です。':'コントローラー、バッテリー、LiDAR、アームなど';
      return;
    }
    const details=document.createElement('details');
    const title=document.createElement('summary');
    title.textContent=line(items[0],saved)+(items.length>1?'　ほか'+(items.length-1)+'種類':'');
    if(items.length===1){summary.textContent=title.textContent;return}
    details.append(title);
    for(const item of items.slice(1)){
      const div=document.createElement('div');
      div.textContent=line(item,saved);
      details.append(div);
    }
    summary.append(details);
  }
  function refresh(){
    const total=selected(working).length;
    for(const [i,tab] of tabs.entries()){
      tab.setAttribute('aria-pressed',String(i===group));
      tab.querySelector('span').textContent=i===2?total:catalog.filter(item=>item.group===i).length;
    }
    $('.go2-apply').textContent=total?'選択を反映（'+total+'種類）':'選択を反映';
    $('.go2-clear').disabled=!total;
    $('.go2-empty').hidden=group!==2||total>0;
  }
  function card(item){
    const el=document.createElement('article');
    el.className='go2-card';
    el.dataset.part=item.id;
    const chosen=working[item.id];
    const label=item.name;
    el.innerHTML=`<div class="go2-photos">${item.pictures.map((pic,idx)=>
      `<button type="button" aria-label="${label}の写真${idx+1}を拡大"><img src="${path+pic}.webp" alt="${label}" loading="lazy"></button>`).join('')}</div>
      <h3>${label}</h3><p>${item.detail}</p>
      <div class="go2-controls"></div>`;
    el.querySelectorAll('.go2-photos button').forEach(button=>button.onclick=()=>{
      zoom.querySelector('img').src=button.querySelector('img').src;
      zoom.querySelector('img').alt=label;
      zoom.querySelector('p').textContent=label;
      zoom.showModal();
    });
    const controls=el.querySelector('.go2-controls');
    const redraw=()=>{
      const replacement=card(item);
      el.replaceWith(replacement);
      if(group===2&&!working[item.id]){
        replacement.remove();
        tabs[2].focus();
      }else replacement.querySelector('.go2-controls button')?.focus({preventScroll:true});
      refresh();
    };
    if(included(item)){
      controls.innerHTML='<span class="go2-standard">標準付属</span>';
    }else if(!chosen){
      controls.innerHTML='<button type="button" class="go2-add" aria-label="'+label+'を追加">追加</button>';
      controls.firstChild.onclick=()=>{ working[item.id]={qty:1,each:false};redraw() };
    }else{
      el.classList.add('is-picked');
      controls.innerHTML=`<div class="go2-step"><button type="button" aria-label="${label}を減らす">−</button>
        <input type="number" min="1" max="${MAX}" step="1" required inputmode="numeric" aria-label="${label}の合計数量" value="${chosen.qty}"><span>${item.unit}</span>
        <button type="button" aria-label="${label}を増やす">＋</button></div>
        <div class="go2-small"><button type="button" class="go2-each" aria-pressed="${chosen.each}">1台に1${item.unit}</button>
        <button type="button" class="go2-remove">解除</button></div>`;
      const input=controls.querySelector('input'),each=controls.querySelector('.go2-each');
      each.hidden=!robotCount()||robotCount()>MAX;
      const change=(n,auto=false)=>{
        chosen.each=auto;
        each.setAttribute('aria-pressed',String(auto));
        if(n===0){delete working[item.id];redraw();return}
        chosen.qty=Math.min(MAX,n);
        input.value=chosen.qty;
      };
      controls.querySelector('.go2-remove').onclick=()=>change(0);
      each.onclick=()=>change(robotCount(),!chosen.each);
      const [minus,plus]=controls.querySelectorAll('.go2-step button');
      minus.onclick=()=>change(chosen.qty-1);
      plus.onclick=()=>change(chosen.qty+1);
      input.oninput=()=>{if(input.validity.valid)change(input.valueAsNumber)};
    }
    return el;
  }
  function paint(){
    grid.replaceChildren(...(group===2?selected(working):catalog.filter(i=>i.group===group)).map(card));
    $('.go2-scroll').scrollTop=0;
    refresh();
  }
  function valid(){
    const invalid=grid.querySelector('input:invalid');
    if(invalid)invalid.reportValidity();
    return !invalid;
  }
  tabs.forEach((button,i)=>button.onclick=()=>{if(valid()){group=i;paint()}});
  $('.go2-clear').onclick=()=>{working={};paint()};
  for(const d of [modal,zoom]){
    d.querySelector('.go2-x').onclick=()=>d.close();
    d.addEventListener('click',e=>{
      const r=d.getBoundingClientRect();
      if(e.target===d && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))d.close();
    });
  }
  open.onclick=()=>{
    if(count && !count.reportValidity())return;
    working=decode(encode(saved));
    group=0;
    $('.go2-model').textContent=(product.value||'Unitree Go2　機種未定')+(robotCount()?'　'+robotCount()+'台':'');
    paint();
    modal.showModal();
  };
  $('.go2-apply').onclick=()=>{
    if(!valid())return;
    saved=working;
    modal.close();
    renderSummary();
    if(form)writeMessage(true);
    else slot.dispatchEvent(new Event('change',{bubbles:true}));
  };
  if(!form){
    slot.optionsForInquiry={
      restore(value){saved=decode(value);renderSummary()},
      serialize(){return encode(saved)},
      sync(){
        for(const item of catalog){
          if(included(item)){delete saved[item.id];continue}
          if(saved[item.id]?.each && robotCount()){
            saved[item.id].qty=Math.min(robotCount(),MAX);
          }
        }
        renderSummary();
      }
    };
    renderSummary();
    return;
  }

  // The shared contact form, confirmation dialog and submission use the same editable message.
  const message=form.elements.message;
  const marker='【Go2 追加オプション】';
  const end='【以上】';
  function writeMessage(changed){
    const lines=selected(saved).map(item=>line(item,saved));
    const clean=stripParts(message.value);
    message.value=[clean,lines.length?[marker,...lines,end].join('\n'):''].filter(Boolean).join('\n\n');
    if(changed){
      try{history.replaceState({...history.state,go2Parts:encode(saved)},'')}catch{}
      message.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
  // A change from a purchase to a trial must not order the original extras.
  const trial=()=>form.elements.category.value==='PoC設計';
  function clearPurchase(){
    saved={};
    message.value=stripParts(message.value).split('\n').filter(line=>
      !/^(?:見積もりと納期を教えてください。|R&D Plusの構成と見積もりについて相談したいです。|希望台数：[1-9][0-9]{0,3}台)$/.test(line)
    ).join('\n').trim();
    renderSummary();
    try{history.replaceState({...history.state,go2Parts:''},'')}catch{}
  }
  form.elements.category.addEventListener('change',()=>{
    slot.hidden=trial() || !isGo2(product.value);
    if(trial())clearPurchase();
  });
  function restoreFromLink(reset){
    slot.hidden=!isGo2(product.value);
    if (trial()) {slot.hidden=true;clearPurchase();return}
    if (slot.hidden) return;
    const fromLink=params.get('go2_options');
    const fromHistory=reset?null:history.state?.go2Parts;
    saved=decode(fromHistory??fromLink);
    if (reset) {
      try{history.replaceState({...history.state,go2Parts:encode(saved)},'')}catch{}
    } else if (fromHistory==null && fromLink==null && !params.get('message')) {
      // Reopen a same-model draft with the quantities shown in its summary.
      const block=message.value.match(/【Go2 追加オプション】\n([\s\S]*?)\n【以上】/);
      for (const row of block?.[1].split('\n')||[]) {
        const qty=Number(row.match(/ × ([1-9][0-9]{0,3})(?:個|台|本|組|セット)$/)?.[1]);
        if(!qty)continue;
        const item=catalog.find(i=>!included(i)&&line(i,{[i.id]:{qty}})===row);
        if(item)saved[item.id]={qty,each:false};
      }
    }
    if (product.value==='Unitree Go2 R&D Plus' && params.get('theme')==='research' && !params.get('use_case')) {
      form.elements.use_case.value='研究・開発';
    }
    renderSummary();
    writeMessage(false);
  }
  restoreFromLink(false);
  form.addEventListener('reset',()=>queueMicrotask(()=>restoreFromLink(true)));
  product.addEventListener('change',()=>{
    slot.hidden=trial() || !isGo2(product.value);
    if(slot.hidden)clearPurchase();
    if(!slot.hidden && product.value==='Unitree Go2 R&D')delete saved.rc;
    if(slot.hidden)saved={};
    renderSummary();
    writeMessage(true);
  });
})();
