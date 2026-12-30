(() => {
 const form=document.getElementById('hk-form'), log=document.getElementById('hk-log');
 const root=document.getElementById('hk');
 const raw=form?.getAttribute('data-hikari-api');
 if(!root||!raw)return;
 const preview=/\.vercel\.app\.?$/i.test(location.hostname);
 if(preview)root.querySelector('.hk-biz-contact')?.setAttribute('href','/contact.html');
 let endpoint;
 try{
   const u=new URL(raw);
   if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/api/hikari'||u.search||u.hash||u.origin===location.origin||/(?:isolated-uat|qa-rc2-|\.vercel\.app$)/i.test(u.hostname))return;
   endpoint=u.href;
 }catch{return;}
 const launch=document.getElementById('hk-launch'),panel=document.getElementById('hk-panel'),close=document.getElementById('hk-close');
 const nav=document.getElementById('nav');
 const navButton=nav?document.querySelector('[aria-controls="nav"]'):null;
 function toggle(open,focus=true){
   panel.hidden=!open;
   launch.hidden=open;
   launch.setAttribute('aria-expanded',String(open));
   if(focus)(open?close:launch).focus();
 }
 function syncNavigation(){
   const open=nav?.classList.contains('open')||navButton?.getAttribute('aria-expanded')==='true'||document.body.classList.contains('nav-is-open');
   root.inert=Boolean(open);
   root.dataset.menu=open?'1':'0';
   if(open&&!panel.hidden)toggle(false,false);
 }
 launch.addEventListener('click',()=>toggle(true));
 close.addEventListener('click',()=>toggle(false));
 panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();toggle(false)}});
 const syncObserver=new MutationObserver(syncNavigation);
 syncObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
 if(nav)syncObserver.observe(nav,{attributes:true,attributeFilter:['class']});
 if(navButton)syncObserver.observe(navButton,{attributes:true,attributeFilter:['aria-expanded']});
 root.hidden=false;
 syncNavigation();
 const area=log.closest('.hk-main'), button=form.querySelector('button'), clear=document.getElementById('hk-clear-chat');
 const input=document.getElementById('hk-question');
 const allowed=new Set([
 'https://robotics.air-admin8.co.jp/products.html','https://robotics.air-admin8.co.jp/products/unitree-g1.html',
 'https://robotics.air-admin8.co.jp/support/university-procurement.html','https://robotics.air-admin8.co.jp/guides/unitree-sdk.html',
 'https://robotics.air-admin8.co.jp/contact.html']);
 // Keep model text inert. Turn recognized Markdown tables into short mobile-friendly lines.
 const plainInline=text=>text.replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/__([^_\n]+)__/g,'$1');
 const tableCells=line=>{
   const v=line.trim();
   if(!v.startsWith('|')||!v.endsWith('|'))return null;
   return v.slice(1,-1).split(/(?<!\\)\|/).map(cell=>plainInline(cell.trim().replace(/\\\|/g,'|')));
 };
 function readableAnswer(text){
   const lines=text.split(/\r?\n/), out=[];
   for(let i=0;i<lines.length;i++){
     const columns=tableCells(lines[i]);
     const delimiter=i+1<lines.length&&tableCells(lines[i+1]);
     const isTable=columns&&columns.length>=2&&columns.length<=8&&delimiter&&delimiter.length===columns.length&&delimiter.every(cell=>/^:?-{3,}:?$/.test(cell));
     if(!isTable){out.push(plainInline(lines[i]).replace(/^\s{0,3}#{1,6}\s+/,'').replace(/^\s{0,3}[-*]\s+/,'・'));continue;}
     i++;
     while(i+1<lines.length){
       const cells=tableCells(lines[i+1]);
       if(!cells||cells.length!==columns.length)break;
       i++;out.push(cells[0],...cells.slice(1).map((value,j)=>'・'+(columns[j+1]||'項目'+(j+1))+'：'+value));
     }
   }
   return out.join('\n').trim();
 }
 // Guided selection is optional and remains available if live chat is offline.
 const handoff=document.createElement('section');
 handoff.id='hk-handoff';
 handoff.innerHTML=`<button id="hk-select" type="button">研究用ロボットを比較・相談する →</button>
  <div id="hk-plan" hidden><strong>どんな作業を試しますか？</strong>
  <p>対象物と動作、必要な記録を整理します。未定のままでも進めます。</p>
  <select aria-label="研究タスク"><option value="">未定・その他</option><option value="arms">双腕操作・模倣学習</option><option value="mobile">移動を伴う双腕操作</option><option value="inspection">巡回・点検</option><option value="education">授業・実習</option></select>
  <div id="hk-candidates"></div>
  <label>担当者に伝える用途の要約<textarea maxlength="400" rows="3" placeholder="例）箱を持ち上げ、手元映像と関節の動きを記録したい"></textarea></label>
  <small>会話全文や連絡先は引き継ぎません。機種・用途は後から変更できます。</small>
  <button type="button" id="hk-review">選択した機種と用途を確認</button><button type="button" id="hk-cancel">選定を取り消す</button></div>
  <div id="hk-final" hidden><strong>相談内容の確認</strong><p></p><a href="/resources.html#model-guide" target="_blank" rel="noopener">公開資料・動画を確認（別タブ）</a><button type="button" id="hk-accept">この内容で相談フォームに進む</button><button type="button" id="hk-edit">選択と要約を編集する</button></div>
  <a href="contact.html">機種を決めずに直接相談する →</a>`;
 log.before(handoff);
 const byId=id=>document.getElementById('hk-'+id);
 const start=byId('select'),plan=byId('plan'),confirmBox=byId('final'),candidate=byId('candidates');
 const task=plan.querySelector('select'),summary=plan.querySelector('textarea');
 const options={
   arms:['unitree-g1-d','agibot-g2'], mobile:['agibot-g2'],
   inspection:['unitree-go2-edu'], education:['agibot-x2-edu']
 };
 const details={
   'unitree-g1-d':'双腕での把持。記録データの同期条件を確認。',
   'agibot-g2':'移動を伴う操作。制御範囲と記録形式を確認。',
   'unitree-go2-edu':'走行と計器の読取りを別々に確認。機体の版は未定です。',
   'agibot-x2-edu':'授業の内容、班数と必要な台数を確認。'
 };
 const selected=()=>[...candidate.querySelectorAll('input:checked')].map(el=>el.value);
 const showStep=step=>{
   [start,plan,confirmBox].forEach(el=>el.hidden=el!==step);
   step.scrollIntoView({block:'nearest'});
   (step.querySelector('select,button')||step).focus({preventScroll:true});
 };
 const questions={
   arms:'左右の手で何を持ち、どの動作を同時に記録しますか？',
   mobile:'移動中の操作と、停止後の操作のどちらが必要ですか？',
   inspection:'夜間の照度、計器までの距離、読みたい数字の大きさは？',
   education:'完成品で実習しますか？ 組み立てから学びますか？'
 };
 const prompt=document.createElement('p');
 prompt.id='hk-task-question';
 prompt.setAttribute('aria-live','polite');
 summary.setAttribute('aria-describedby',prompt.id);
 summary.closest('label')?.before(prompt);
 if(!prompt.isConnected)summary.before(prompt);
 let previousTask='';
 task.onchange=()=>{
   if(previousTask!==task.value){
     summary.value='';
     try{sessionStorage.removeItem('aa8-selected-task')}catch{}
   }
   previousTask=task.value;
   prompt.textContent=questions[task.value]||'機種を選ばず、確認したいことだけでも相談できます。';
   candidate.replaceChildren();
   for (const id of options[task.value] || []){
     const product=document.getElementById(id);
     if(!product?.matches('article.research-product-card'))continue;
     const row=document.createElement('label'),check=document.createElement('input');
     check.type='checkbox';check.value=product.id;
     const pic=product.querySelector('img').cloneNode();pic.alt='';
     const name=product.id==='unitree-go2-edu'?'Unitree Go2':product.querySelector('img').alt;
     const link=document.createElement('a');link.href=product.querySelector('.product-link').getAttribute('href');link.textContent='製品詳細 →';
     const note=document.createElement('small');note.textContent=details[product.id];
     row.append(check,pic,document.createTextNode(name+'　個別見積り'));candidate.append(row,note,link);
   }
   if(!candidate.childElementCount)candidate.textContent='機種を選ばず、作業内容だけで相談できます。';
 };
 function resetPlan(){
   summary.value='';task.value='';task.onchange();confirmBox.querySelector('p').textContent='';
   try{sessionStorage.removeItem('aa8-selected-task')}catch{}
   showStep(start);
 }
 start.onclick=()=>{task.onchange();showStep(plan)};
 document.getElementById('r-assistant').onclick=()=>{toggle(true);start.click()};
 // Guidance links supply a public topic, never a user selection or transcript.
 const hint=new URLSearchParams(location.search).get('select');
 if (hint==='task' || Object.hasOwn(options,hint)) {
   const openTopic=()=>{
     task.value=hint==='task'?'':hint;
     toggle(true);start.click();
     const here=new URL(location.href);
     here.searchParams.delete('select');
     here.hash='';
     history.replaceState(history.state,'',here.href);
   };
   if(document.readyState==='complete')openTopic();
   else window.addEventListener('load',openTopic,{once:true});
 }
 byId('edit').onclick=()=>showStep(plan);
 byId('cancel').onclick=resetPlan;
 clear.addEventListener('click',()=>{resetPlan();input.focus()});
 byId('review').onclick=()=>{
   const labels=selected().map(id=>id==='unitree-go2-edu'?'Unitree Go2':document.getElementById(id).querySelector('img').alt);
   confirmBox.querySelector('p').textContent=(labels.join(' / ')||'機種未定')+'\n'+(summary.value.trim()||'用途未定');
   showStep(confirmBox);
 };
 byId('accept').onclick=()=>{
   try{sessionStorage.setItem('aa8-selected-task',JSON.stringify({confirmed:true,ids:selected(),summary:summary.value.trim(),at:Date.now()}))}
   catch{confirmBox.querySelector('p').textContent='このブラウザでは引き継げません。直接相談をご利用ください。';return}
   location.assign('contact.html?from_hikari=1');
 };

 let pending=false, previous='';
 const scroll=()=>{area.scrollTop=area.scrollHeight;};
 root.querySelectorAll('[data-hk-suggestion]').forEach(suggestion=>{
   suggestion.addEventListener('click',()=>{
     if(pending)return;
     input.value=suggestion.firstChild.textContent.trim();
     input.focus();
   });
 });
 clear.addEventListener('click',()=>{if(pending)return;previous='';log.replaceChildren();input.value='';input.focus();});
 form.addEventListener('submit',async event=>{
   event.preventDefault();event.stopImmediatePropagation();
   const question=input.value.trim();
   if(pending||!question)return;
   let title=document.createElement('p');
   title.className='hk-biz-heading';title.textContent=question;
   let status=document.createElement('p');
   status.className='hk-uat-result';status.textContent='回答を確認しています…';
   log.append(title,status);scroll();
   // Keep the local selection and manual handoff available on Preview.
   if(preview){
     status.textContent='プレビューではAIの自由回答を停止しています。用途の選択と相談内容の確認はご利用いただけます。';
     const next=document.createElement('button');
     next.type='button';
     next.textContent='用途を選んで相談する';
     next.onclick=()=>start.click();
     status.append(document.createElement('br'),next);
     scroll();return;
   }
   pending=true;button.disabled=true;clear.disabled=true;
   try{
     const response=await fetch(endpoint,{method:'POST',credentials:'omit',redirect:'error',body:new URLSearchParams({question,previous}),signal:AbortSignal.timeout(28000)});
     const data=await response.json();
     if(response.status===400&&data.error==='CONTACT_DATA'){
       title.remove();status.textContent='連絡先はチャットに入力せず、公式相談フォームをご利用ください。';return;
     }
     if(response.status===429){
       status.textContent='ただいま混み合っています。時間をおいて再度お試しいただくか、公式相談フォームをご利用ください。';return;
     }
     if(response.status===503&&data.error==='CHAT_DISABLED'){
       status.textContent='AI案内は現在停止中です。「導入相談」からお問い合わせください。';return;
     }
     if(!response.ok||typeof data.text!=='string'||!data.text.trim()||!Array.isArray(data.links))throw Error('qa');
     status.textContent=readableAnswer(data.text)||data.text;previous=question;input.value='';
     for(const item of data.links.slice(0,2)){
       if(!allowed.has(item?.url)||typeof item.label!=='string')continue;
       const a=document.createElement('a');a.textContent=item.label;a.href=item.url;a.className='hk-biz-link';log.append(a);
     }
   }catch{status.textContent='回答を取得できませんでした。「導入相談」からご相談ください。';}
   finally{pending=false;button.disabled=false;clear.disabled=false;scroll();}
 },true);
})();
