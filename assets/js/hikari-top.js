(() => {
 const form=document.getElementById('hk-form'), log=document.getElementById('hk-log');
 const root=document.getElementById('hk');
 const raw=form?.getAttribute('data-hikari-api');
 if(!root||!raw)return;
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
