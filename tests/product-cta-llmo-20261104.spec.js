const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:4173';
const GENERIC = [
 { slug:'unitree-g1', product:'Unitree G1', maker:'Unitree', selector:'.g1-button.secondary[href*="contact.html?product="]' },
 { slug:'unitree-g1-plus', product:'Unitree G1+', maker:'Unitree', selector:'.g1-button.primary[href*="contact.html?product="]' },
 { slug:'unitree-h2', product:'Unitree H2', maker:'Unitree', selector:'.g1-button.primary[href*="contact.html?product="]' },
 { slug:'unitree-h2-x', product:'Unitree H2-X', maker:'Unitree', selector:'.g1-button.primary[href*="contact.html?product="]' },
 { slug:'agibot-a3-ultra', product:'AGIBOT A3 Ultra', maker:'AGIBOT', selector:'.g1-button.secondary[href*="contact.html?product="]' },
];
const ALL = [
 'unitree-g1','unitree-g1-d','unitree-g1-plus','unitree-h2','unitree-h2-d',
 'unitree-h2-x','unitree-h2-plus','unitree-go2','agibot-x2-edu','agibot-a3-ultra','agibot-g2'
];

test('CTA 5 models: real PC/SP product click passes source, maker and general intent without posting', async ({ page }) => {
 for (const width of [1440,390,360]) {
  await page.setViewportSize({width,height:900});
  for (const entry of GENERIC) {
   await page.goto(BASE + '/products/' + entry.slug + '.html', {waitUntil:'domcontentloaded'});
   const link=page.locator(entry.selector).first();
   await expect(link).toBeVisible();
   const target=new URL(await link.getAttribute('href'),BASE);
   expect(target.searchParams.get('product')).toBe(entry.product);
   expect(target.searchParams.get('maker')).toBe(entry.maker);
   expect(target.searchParams.get('service')).not.toBe('university-procurement');
   await link.click();
   await expect(page).toHaveURL(/\/contact\.html\?/);
   const form=page.locator('[data-contact-form]');
   await expect(form.locator('[name="source_product"]')).toHaveValue(entry.product);
   await expect(form.locator('[name="source_maker"]')).toHaveValue(entry.maker);
   await expect(form.locator('[name="category"]')).toHaveValue('導入条件整理');
   const expectedSourcePage = entry.slug === 'unitree-g1'
     ? 'https://robotics.air-admin8.co.jp/products/unitree-g1.html'
     : BASE+'/products/'+entry.slug+'.html';
   await expect(form.locator('[name="source_page"]')).toHaveValue(expectedSourcePage);
   await expect(page.locator('[data-contact-confirm]')).not.toHaveJSProperty('open',true);
  }
 }
});

test('PC1440 SP390 SP360: all 11 products are readable with no document horizontal scroll', async ({page}) => {
 for (const width of [1440,390,360]) {
  await page.setViewportSize({width,height:900});
  for(const slug of ALL){
   await page.goto(BASE+'/products/'+slug+'.html',{waitUntil:'domcontentloaded'});
   await expect(page.locator('h1').first()).toBeVisible();
   const data=await page.evaluate(()=>({
    viewport:innerWidth,
    documentWidth:document.documentElement.scrollWidth,
    contacts:document.querySelectorAll('a[href*="contact.html"]').length,
    schemas:[...document.querySelectorAll('script[type="application/ld+json"]')].map(x=>{
      try{return JSON.parse(x.textContent)['@type']}catch{return null}
    }),
   }));
   expect(data.documentWidth,slug+' at '+width).toBeLessThanOrEqual(data.viewport+2);
   expect(data.contacts,slug+' has no consultation CTA').toBeGreaterThan(0);
   expect(data.schemas.filter(x=>x==='Product'),slug+' Product schema').toHaveLength(1);
  }
 }
});

test('H2-X wording only uses H2-X, and intentional university G1+ EDU remains explicit',async ({page})=>{
 await page.goto(BASE+'/products/unitree-h2-x.html');
 await expect(page.getByRole('heading',{name:'何を検証するかから、H2-Xを選ぶ。'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'何を検証するかから、H2を選ぶ。'})).toHaveCount(0);
 await page.goto(BASE+'/products/unitree-g1-plus.html');
 const edu=page.locator('a[href*="product=Unitree%20G1%2B%20EDU"]').first();
 await expect(edu).toHaveAttribute('href',/service=university-procurement/);
});

for (const width of [1440,390,360]) {
 test('Go2 resources keep the original selection and scroll position at '+width, async ({page,context}) => {
  await page.setViewportSize({width,height:850});
  await page.emulateMedia({reducedMotion:'reduce'});
  const expected=[
   'https://www.unitree.com/go2/',
   'https://github.com/unitreerobotics/unitree_sdk2',
   'https://github.com/unitreerobotics/unitree_ros2'
  ];
  for (const url of expected) await context.route(url, route => route.fulfill({contentType:'text/html',body:'<title>Reference</title>'}));
  await page.goto(BASE+'/products/unitree-go2.html');
  await expect(page).toHaveTitle(/Unitree Go2.*AIR.*PRO.*R&D/);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content",/22_go2\.png$/);
  await expect(page.locator("head")).not.toContainText("Go2 EDU");
  await page.locator('#configuration').selectOption({label:'Unitree Go2 R&D'});
  await page.locator('#quantity').fill('3');
  await page.locator('.g1-anchor-nav a[href="#development"]').click();
  await expect(page.locator('.g1-anchor-nav [aria-current]')).toHaveCount(1);
  await expect(page.locator('.g1-anchor-nav [aria-current]')).toHaveAttribute('href','#development');
  await expect.poll(()=>page.evaluate(()=>{
   const top=document.querySelector('#development').getBoundingClientRect().top;
   const bottom=document.querySelector('.g1-anchor-nav').getBoundingClientRect().bottom;
   return Math.abs(top-bottom);
  })).toBeLessThanOrEqual(1);
  const refs=page.locator('#development .references a');
  await expect(refs).toHaveCount(3);
  const marks=await refs.evaluateAll(links=>links.map(link=>{
   const icon=getComputedStyle(link,'::before');
   const box=link.getBoundingClientRect();
   return {
    github:icon.maskImage.includes('/assets/img/github-mark.svg') && parseFloat(icon.width)>=14,
    label:link.getAttribute('aria-label').includes('GitHub'),
    fits:box.left>=0 && box.right<=innerWidth && link.scrollWidth<=link.clientWidth+1
   };
  }));
  expect(marks).toEqual([false,true,true].map(github=>({github,label:github,fits:true})));
  await page.evaluate(async()=>{
   const icon=new Image();
   icon.src='/assets/img/github-mark.svg';
   await icon.decode();
  });
  for(const [i,url] of expected.entries()){
   const state=()=>page.evaluate(()=>[location.href,scrollY,document.querySelector('#configuration').value,document.querySelector('#quantity').value]);
   const before=await state();
   const [popup]=await Promise.all([context.waitForEvent('page'),refs.nth(i).click()]);
   await expect(popup).toHaveURL(url);
   expect(await popup.evaluate(()=>window.opener===null)).toBe(true);
   await popup.close();
   expect(await state()).toEqual(before);
  }
  const link=page.locator('.plan a.primary');
  const target=new URL(await link.getAttribute('href'),BASE);
  expect(target.searchParams.get('product')).toBe('Unitree Go2 R&D');
  expect(target.searchParams.get('message')).toContain('3台');
  await link.click();
  await expect(page.locator('#contact-form [name="product"]')).toHaveValue('Unitree Go2 R&D');
 });
}

for (const width of [390,1440]) {
 test('Go2 accessories carry photos, quantities and R&D Plus inquiry at '+width,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  const loc=s=>page.locator(s);
  const click=s=>loc(s).click();
  const field=name=>loc('#contact-form [name="'+name+'"]');
  await page.goto(BASE+'/products/unitree-go2.html#contact-product');
  await loc('#configuration').selectOption('Unitree Go2 PRO');
  await loc('#quantity').fill('8');
  await click('.go2-open');
  const photos=new Set();
  for (const [group,total] of [15,7].entries()) {
   await click('[data-group="'+group+'"]');
   await expect(loc('.go2-card')).toHaveCount(total);
   for (const url of await loc('.go2-photos img').evaluateAll(images=>Promise.all(images.map(async img=>{
    img.loading='eager';
    await img.decode();
    return img.src;
   })))) photos.add(url);
   expect(await loc('.go2-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
   if(!group){
    await click('[data-part=rc] .go2-photos button:first-child');
    await expect(loc('.go2-picture')).toBeVisible();
    await page.keyboard.press('Escape');
    await click('[data-part=rc] .go2-add');
    await click('[data-part=rc] .go2-each');
    await click('[data-part=bs] .go2-add');
    await loc('[data-part=bs] input').fill('4');
   } else await click('[data-part=d1] .go2-add');
  }
  expect(photos.size).toBe(22);
  await click('.go2-apply');
  await loc('#quantity').fill('6');
  await click('.go2-open');
  await click('.go2-clear');
  await page.keyboard.press('Escape');
  await click('.plan a.primary');
  const note=field('message');
  await expect(note).toHaveValue(/ハンドコントローラー × 6個[\s\S]+標準バッテリー × 4本[\s\S]+ロボットアーム D1 × 1台/);
  await page.goBack();
  await loc('#configuration').selectOption('Unitree Go2 R&D');
  await click('.go2-open');
  await expect(loc('[data-part=rc] .go2-standard')).toBeVisible();
  await click('.go2-apply');
  await click('.go2-plus');
  await expect(field('product')).toHaveValue('Unitree Go2 R&D Plus');
  await expect(note).not.toHaveValue(/ハンドコントローラー/);
  await expect(note).toHaveValue(/標準バッテリー × 4本/);
  const direct=BASE+'/contact.html?product=Unitree%20Go2%20R%26D%20Plus&maker=Unitree&theme=research';
  await page.goto(direct);
  await expect(field('product')).toHaveValue('Unitree Go2 R&D Plus');
  await expect(field('source_maker')).toHaveValue('Unitree');
  await expect(field('source_theme')).toHaveValue('research');
  await expect(field('use_case')).toHaveValue('研究・開発');
  await click('.go2-open');
  await click('[data-group="1"]');
  await click('[data-part=mi] .go2-add');
  await click('.go2-apply');
  await expect(note).toHaveValue(/MID-360 LiDAR × 1台/);
  await page.goto(BASE+'/contact.html?product=Unitree%20G1');
  await expect(loc('[data-go2-options]')).toBeHidden();
  await expect(note).not.toHaveValue(/MID-360/);
  await page.goto(direct+'&go2_options=rc.0,xx.1,mi.10000,bl.2');
  await expect(note).toHaveValue(/^【Go2 追加オプション】\n大容量バッテリー × 2本\n【以上】$/);
 });
}
