// P1 regression: one shared layout source and one contact prefill system
// across all 13 product pages. Never submit an actual inquiry.
const { test, expect } = require('@playwright/test');
const master = require('../data/products.json');
const ROOT = process.env.R3_INDEPENDENT === '1' ? 'http://127.0.0.1:4183' : 'http://127.0.0.1:4173';
const PUBLIC = 'https://robotics.air-admin8.co.jp';

for (const model of ['G1', 'Go2', 'H2']) {
  for (const width of [1440, 390, 360]) {
    test('MASTER ' + model + ' ' + width, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(ROOT + '/products/unitree-' + model.toLowerCase() + '.html', { waitUntil: 'domcontentloaded' });
      const main = page.locator('main[data-aa8-product-standard="3.1"][data-aa8-visual-version="3.3"]');
      await expect(main.locator('h1')).toHaveText('Unitree ' + model);
      await expect(page.locator('link[href*="product-standard-v33.css"]')).toHaveCount(1);
      await expect(page.locator('header.site-header')).toBeVisible();
      await expect(page.locator('footer.footer')).toBeVisible();
      await expect(main.locator('table').first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const cta = main.locator('a.g1-button[href*="contact.html?product="]:visible').first();
      await expect(cta).toBeVisible();
      await cta.click();
      await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/contact\.html\?/);
      await expect(page.locator('form [name="product"]')).toHaveValue('Unitree ' + model);
    });
  }
}

// Use the painted foreground and background, not only the declared tokens.
const renderedContrast = locator => locator.evaluate(el => {
  const { color, backgroundColor } = getComputedStyle(el);
  const luminance = css => css.match(/\d+(?:\.\d+)?/g).slice(0, 3)
    .map(x => Number(x) / 255)
    .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
    .reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
  const values = [luminance(color), luminance(backgroundColor)].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
});

for (const width of [1440, 390, 360]) {
  test('MASTER spacing and TOP primary/secondary ' + width, async ({ page }) => {
    await page.setViewportSize({width, height:900});
    await page.goto(ROOT + '/index.html', {waitUntil:'domcontentloaded'});
    const scale = require('../ops/brand-preview/figma-product-v33-tokens.json').spacing;
    for (const [key, token] of Object.entries(scale)) {
      await expect(page.locator('html')).toHaveCSS('--aa8-space-' + key, token.$value);
    }
    const hero = page.locator('.r3 .hero .actions');
    const buttons = hero.locator('.button');
    await expect(buttons).toHaveCount(2);
    for (const button of await buttons.all()) {
      await expect(button).toBeVisible();
      const box=await button.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(width>640 ? 60 : 54);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await renderedContrast(button)).toBeGreaterThanOrEqual(4.5);
    }
    if (width===1440) {
      await expect(hero).toHaveCSS('column-gap','16px');
      await page.evaluate(()=>document.documentElement.style.setProperty('--aa8-space-16','19px'));
      await expect(hero).toHaveCSS('column-gap','19px');
    }
  });
}

for (const width of [1440, 390, 360]) {
  for (const product of master.products) {
    test('HP shared Header/Footer and CTA prefill ' + product.id + ' ' + width + 'px', async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const sharedMenuFingerprint = async () => page.evaluate(() => {
        const snap = selector => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const style = getComputedStyle(el), rect = el.getBoundingClientRect();
          return {
            position: style.position, color: style.color,
            background: style.backgroundColor,
            width: Math.round(rect.width), height: Math.round(rect.height)
          };
        };
        return {
          header: snap('header.site-header'),
          nav: snap('header.site-header nav.nav'),
          link: snap('header.site-header nav.nav a'),
          cta: snap('header.site-header nav.nav .nav-cta')
        };
      });
      let homepageMenu = null;
      if (width <= 390) {
        // Google Fonts/third-party timing must not make the local menu test
        // depend on idle network; DOMContentLoaded waits for deferred scripts.
        await page.goto(ROOT + '/index.html', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('header.site-header button.menu')).toBeVisible();
        await page.locator('header.site-header button.menu').click();
        homepageMenu = await sharedMenuFingerprint();
      }
      await page.goto(ROOT + '/' + product.detailPage, { waitUntil: 'networkidle' });
      // V3.3 real-browser policy: prove *computed* mother font and neutral
      // specifications on every public product, not only CSS file existence.
      await expect(page.locator('main[data-aa8-visual-version="3.3"]')).toHaveCount(1);
      await expect(page.locator('link[href*="product-standard-v33.css"]')).toHaveCount(1);
      for (const button of await page.locator('main .g1-button.primary:visible,main .g1-button.secondary:visible, main .button.primary:visible').all()) {
        expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await expect(button).toHaveCSS('background-image', 'none');
        expect(await renderedContrast(button)).toBeGreaterThanOrEqual(4.5);
      }
      const v33 = await page.evaluate(() => {
        const c = el => getComputedStyle(el).backgroundColor;
        const main = document.querySelector('main[data-aa8-visual-version="3.3"]');
        const neutral = ['rgb(255, 255, 255)', 'rgb(245, 245, 245)', 'rgb(238, 238, 238)'];
        const category = '.g1-spec-group,.a2-category-row,.x2-category-row,.spec-group,.group-row';
        const specs = [...main.querySelectorAll('table')].map(table => ({
          table: c(table),
          section: c(table.closest('section') || table.parentElement),
          rows: [...table.querySelectorAll('tbody tr')].map((row, i) => ({
            rendered: c(row),
            expected: row.matches(category) ? neutral[2] : neutral[
              (table.matches('.g1-spec-table')
                ? [...table.querySelectorAll('tbody tr:not(.g1-spec-group)')].indexOf(row)
                : i) % 2
            ],
          })),
        }));
        const x2 = main.querySelector('#specs .spec-table');
        const x2Rows = x2 ? [...x2.querySelectorAll('p')].map((row, i) => ({
          rendered: c(row),
          expected: i % 2 ? neutral[1] : neutral[0],
        })) : [];
        return {
          font: getComputedStyle(main).fontFamily,
          bodyFont: getComputedStyle(document.body).fontFamily,
          bodyInk: getComputedStyle(document.body).color,
          footer: c(document.querySelector('footer.footer')),
          specCount: specs.length + (x2 ? 1 : 0),
          surfaces: specs.flatMap(x => [x.table, x.section]).concat(x2 ? [
            c(main.querySelector('#specs')),c(x2)] : []),
          violations: specs.flatMap(x => x.rows.filter(r => r.rendered !== r.expected))
            .concat(x2Rows.filter(r => r.rendered !== r.expected)),
        };
      });
      expect(v33.font, product.id + ' Noto body font').toContain('Noto Sans JP');
      expect(v33.bodyFont, product.id + ' site Noto font').toContain('Noto Sans JP');
      expect(v33.bodyInk, product.id + ' corporate text').toBe('rgb(51, 51, 51)');
      expect(v33.footer, product.id + ' corporate light footer').toBe('rgb(244, 248, 250)');
      expect(v33.specCount, product.id + ' missing specs').toBeGreaterThan(0);
      expect(v33.surfaces, product.id + ' blue/colored spec surface')
        .toEqual(v33.surfaces.map(() => 'rgb(255, 255, 255)'));
      expect(v33.violations, product.id + ' wrong white/grey row pattern').toEqual([]);
      await expect(page.locator('header.site-header[data-shared-layout="header"]')).toHaveCount(1);
      await expect(page.locator('footer.footer[data-shared-layout="footer"]')).toHaveCount(1);
      // Shared shell is not only a presence check: real SP menu must open,
      // expose navigation and close by Escape without horizontal overflow.
      if (width <= 390) {
        const button = page.locator('header.site-header button.menu');
        const nav = page.locator('header.site-header nav.nav');
        await expect(button).toBeVisible();
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        await button.click();
        await expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(await sharedMenuFingerprint(), product.id + ' must match actual homepage SP layout')
          .toEqual(homepageMenu);
        const navConsult = nav.locator('a[href*="contact.html"]').first();
        await expect(navConsult).toBeVisible();
        const navHref = await navConsult.getAttribute('href');
        expect(new URL(navHref, PUBLIC + '/' + product.detailPage).pathname).toBe('/contact.html');
        await page.keyboard.press('Escape');
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        await expect(nav).toBeHidden();
        expect(await page.evaluate(() => document.documentElement.scrollWidth))
          .toBeLessThanOrEqual(width + 2);
      }
      const links = await page.locator('main a[href*="contact.html"]').evaluateAll(
        nodes => nodes.map(n => n.getAttribute('href')).filter(Boolean));
      const actual = links.map(link => {
        try { return new URL(link, PUBLIC + '/' + product.detailPage); }
        catch (_) { return null; }
      }).filter(x => x && x.pathname === '/contact.html' &&
                    x.searchParams.get('product'));
      expect(actual.length, 'No product CTA for ' + product.id).toBeGreaterThan(0);
      const chosen = actual[0];
      const productParam = chosen.searchParams.get('product');
      await page.goto(ROOT + chosen.pathname + chosen.search, { waitUntil: 'networkidle' });
      await expect(page.locator('form [name="product"]')).toHaveValue(productParam);
      await expect(page.locator('#contact-form')).toBeVisible();
      // Never submit the form or write a customer record.
    });
  }
}

// HIKARI TOP: real browser integration; model responses are fixtures only.
for (const width of [1440, 761, 760, 601, 600, 390, 360, 320]) {
  test('HIKARI and back-to-top share one row without overlap at ' + width + 'px', async ({ page }) => {
    let apiRequests = 0;
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === ROOT) return route.continue();
      if (url.pathname === '/api/hikari') apiRequests++;
      return route.abort();
    });
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 780 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(ROOT + '/index.html');

    const launch = page.getByRole('button', { name: /AIに質問する/ });
    const backToTop = page.locator('.aa8-back-to-top');
    const dialog = page.getByRole('dialog', { name: 'HIKARI', exact: true });
    await expect(launch).toBeVisible();
    await expect(backToTop).toHaveCSS('opacity', '0');
    await launch.focus();
    await page.keyboard.press('Tab');
    await expect(backToTop).not.toBeFocused({ timeout: 1000 });
    await expect(page.getByRole('button', { name: 'ページ上部へ戻る' })).toHaveCount(0);
    const initialLaunch = await launch.boundingBox();
    await page.evaluate(() => window.scrollTo({ top: 1000, behavior: 'instant' }));
    await expect(backToTop).toHaveCSS('opacity', '1');

    // An opacity check and separate locator reads can span different scroll
    // and style passes. Sample both controls in the same layout until docked.
    const checkGap = () => expect.poll(() => page.evaluate(() => {
      const button = document.getElementById('hk-launch');
      const arrow = document.querySelector('.aa8-back-to-top.is-visible');
      if (!button || !arrow) return { shown: false };
      const b = button.getBoundingClientRect();
      const a = arrow.getBoundingClientRect();
      return {
        shown: getComputedStyle(arrow).opacity === '1' && b.width > 0 && a.width > 0,
        inside: b.left >= 0 && a.right <= innerWidth && a.top >= 0 && b.bottom <= innerHeight,
        xGapAtLeast12: a.left - b.right >= 12,
        sameRow: Math.abs((b.top + b.height / 2) - (a.top + a.height / 2)) <= 1,
      };
    }), { message: 'both visible, inside the viewport and on one row with at least a 12px gap', timeout: 1500 })
      .toEqual({ shown: true, inside: true, xGapAtLeast12: true, sameRow: true });
    await checkGap();
    await launch.click();
    await expect(dialog).toBeVisible();
    await expect(backToTop).toBeHidden();
    await dialog.getByRole('button', { name: '閉じる', exact: true }).click();
    await expect(launch).toBeFocused();
    await expect(backToTop).toHaveCSS('opacity', '1');
    await checkGap();
    await backToTop.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(backToTop).toHaveCSS('opacity', '0');
    await expect(launch).toBeVisible();
    await expect.poll(() => launch.boundingBox()).toEqual(initialLaunch);
    await expect(page.getByRole('button', { name: 'ページ上部へ戻る' })).toHaveCount(0);
    expect(apiRequests).toBe(0);
  });
}

for (const path of ['/index.html', '/products.html']) {
  test('Back-to-top: keyboard returns focus to the page heading on ' + path, async ({ page }) => {
    await page.route('**/*', route => new URL(route.request().url()).origin === ROOT
      ? route.continue() : route.abort());
    await page.setViewportSize({ width: 390, height: 780 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(ROOT + path);
    const arrow = page.getByRole('button', { name: 'ページ上部へ戻る' });
    const heading = page.getByRole('heading', { level: 1 });
    await expect(arrow).toHaveCount(0);
    await page.evaluate(() => window.scrollTo({ top: 1000, behavior: 'instant' }));
    await expect(arrow).toBeVisible();
    const beforeArrow = path === '/index.html'
      ? page.getByRole('button', { name: /AIに質問する/ })
      : page.locator('footer a:visible').last();
    await beforeArrow.focus();
    await page.keyboard.press('Tab');
    await expect(arrow).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(heading).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(arrow).toHaveCount(0);
  });
}

{
const origin=ROOT;
const api='https://hikari-api-rc2.restless-sea-1788.workers.dev/api/hikari';
const responses=[
 [200,{text:'| 項目 | Standard | Ultimate |\n|---|---:|---:|\n| 総自由度 | 17自由度 | 19自由度 |\n\n**Ultimateの移動方式**\n- 差動駆動方式',links:[]}],
 [200,{text:'日本国内での販売価格と確定納期は公開しておりません',links:[{label:'お問い合わせフォーム',url:'https://robotics.air-admin8.co.jp/contact.html'}]}],
 [429,{error:'RATE_LIMITED'}],
 [502,{error:'CHAT_UNAVAILABLE'}],
 [503,{error:'CHAT_DISABLED'}],
 [200,{text:'復旧後のご案内',links:[]}]
];
for(const width of [1440,390,360]){
 test('HIKARI TOP Japanese chat and shared navigation at '+width,async({page})=>{
   await page.setViewportSize({width,height:900});
   let calls=0;
   await page.route('**/*',route=>{
     const r=route.request();
     if(r.url().startsWith(origin+'/')) return route.continue();
     if(r.url()===api&&r.method()==='POST'){
        const b=new URLSearchParams(r.postData());
        expect(b.get('question')).toBeTruthy();
        expect(r.headers().cookie).toBeUndefined();
        const [status,json]=responses[calls++];
        return route.fulfill({status,json,headers:{'Access-Control-Allow-Origin':origin}});
     }
     return route.abort();
   });
   await page.goto(origin+'/index.html');
   const launch=page.getByRole('button',{name:/AIに質問する/});
   const navButton=page.locator('button[aria-controls="nav"]');
   await expect(launch).toBeVisible();
   expect(await renderedContrast(launch)).toBeGreaterThanOrEqual(4.5);
   if(width<600 && await navButton.isVisible()){
     await navButton.click();
     await expect(launch).toBeHidden();
     await navButton.click();
     await expect(launch).toBeVisible();
   }
   await launch.click();
   const dialog=page.getByRole('dialog',{name:'HIKARI',exact:true});
   const box=await dialog.boundingBox();
   expect(box.x).toBeGreaterThanOrEqual(0);
   expect(box.x+box.width).toBeLessThanOrEqual(width+.5);
   await expect(dialog.getByText('ロボット選びを、お手伝いします。',{exact:true})).toBeVisible();
   await expect(dialog.getByText('用途や導入の流れを気軽に聞いてください。',{exact:true})).toBeVisible();
   const questionInput=dialog.getByRole('textbox',{name:'質問を入力'});
   await expect(questionInput).toHaveAttribute('placeholder','質問を入力');
   const send=dialog.getByRole('button',{name:'質問を送信'});
   await expect(send).toHaveText('送信');
   expect(await renderedContrast(send)).toBeGreaterThanOrEqual(4.5);
   for(const label of ['研究用の機種を探す','PoCの進め方を知る']){
      await dialog.getByRole('button',{name:label,exact:true}).click();
      await expect(questionInput).toHaveValue(label);
      await expect(questionInput).toBeFocused();
      expect(calls).toEqual(0);
   }
   const contact=dialog.getByRole('link',{name:'導入相談',exact:true});
   await expect(contact).toHaveAttribute('href','https://robotics.air-admin8.co.jp/contact.html');
   const render=dialog.locator('#hk-log');
   const pairs=[
     ['G1-D の仕様を教えてください','Standard：17自由度'],
     ['日本国内の販売価格を教えてください','公開しておりません'],
     ['利用上限の確認','ただいま混み合っています'],
     ['障害の確認','回答を取得できませんでした'],
     ['停止時の確認','AI案内は現在停止中です'],
     ['復旧時の確認','復旧後のご案内']
   ];
   for(const [question,reply] of pairs){
      await dialog.getByRole('textbox',{name:'質問を入力'}).fill(question);
      await dialog.getByRole('button',{name:'質問を送信'}).click();
      await expect(render.getByText(reply,{exact:false})).toBeVisible();
      await expect(contact).toBeVisible();
   }
   await expect(render).not.toContainText('|---');
   await expect(render).toContainText('Ultimate：19自由度');
   await expect(render.getByRole('link',{name:'お問い合わせフォーム',exact:true})).toHaveAttribute('href','https://robotics.air-admin8.co.jp/contact.html');
   await dialog.getByRole('button',{name:'閉じる',exact:true}).press('Escape');
   await expect(launch).toBeFocused();
   expect(calls).toEqual(6);
   await page.goto(origin+'/products/unitree-g1.html');
   await expect(launch).toHaveCount(0);
 });
}
}

// Existing TOP only. The unbuilt V1.3 layout is not an acceptance baseline.
for (const width of [1440, 1280, 640, 390, 360, 320]) {
  test('R2 TOP body contract ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(ROOT + '/index.html', {waitUntil:'load'});
    const h = page.locator('main .hero h1');
    const primary = page.locator('main .hero .actions a.primary');
    await expect(h).toBeVisible();
    await expect(primary).toBeVisible();
    const shot = await page.evaluate(() => {
      const css = selector => getComputedStyle(document.querySelector(selector));
      const head = css('main .hero h1');
      const a = css('main .hero .actions a.primary');
      return {
        plain: [...document.querySelectorAll('main > section')].every(el=>getComputedStyle(el).backgroundImage==='none'),
        bg: [...document.querySelectorAll('main > section')].map(el => getComputedStyle(el).backgroundColor),
        hero: [head.color,head.fontSize,head.lineHeight], button:[a.backgroundColor,a.color],
        overflow: document.documentElement.scrollWidth - innerWidth,
        loaded: [...document.styleSheets].filter(s=>s.href && s.href.includes('/home-hero.css?')).length
      };
    });
    console.log('TOP',width,JSON.stringify(shot));
    expect(shot.bg.length).toBeGreaterThan(0);
    expect([...new Set(shot.bg)]).toEqual(['rgb(255, 255, 255)']);
    expect(shot.plain).toBe(true);
    expect(shot.loaded).toBe(1);
    expect(shot.hero[0]).toBe('rgb(21, 25, 29)');
    const size = width <= 640 ? Math.max(29, Math.min(33, width*.082)) : Math.max(38,Math.min(53,width*.037));
    expect(parseFloat(shot.hero[1])).toBeCloseTo(size,1);
    expect(parseFloat(shot.hero[2])).toBeCloseTo(size*1.375,1);
    expect(shot.button).toEqual(['rgb(0, 105, 181)','rgb(255, 255, 255)']);
    expect(await renderedContrast(primary)).toBeGreaterThanOrEqual(4.5);
    expect(shot.overflow).toBeLessThanOrEqual(1);
    await expect(page.locator('header.site-header')).toHaveCount(1);
    await expect(page.locator('footer.footer')).toHaveCount(1);
    const actions = page.locator('main .hero .actions a');
    await expect(actions).toHaveCount(2);
    for (const cta of await actions.all()) {
      const box = await cta.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(width <= 640 ? 54 : 60);
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(width+1);
    }
  });
}

for (const width of [1440, 390, 360]) {
  for (const choice of ['', 'Unitree Go2 AIR', 'Unitree Go2 PRO', 'Unitree Go2 R&D']) {
    test('R2 Go2 neutral quote ' + (choice || 'undecided') + ' ' + width, async ({ page }) => {
      await page.setViewportSize({width,height:900});
      await page.goto(ROOT+'/products/unitree-go2.html');
      const config=page.locator('#configuration');
      await expect(config).toHaveValue('');
      if (choice) {
        await config.selectOption({label:choice});
        await page.locator('#quantity').fill('2');
        await page.locator('#purpose').selectOption({label:'巡回・点検'});
      }
      const quote=page.locator('main a[data-product-cta][href*="request_type=quote"]');
      await expect(quote).toHaveCount(1);
      const dest=new URL(await quote.getAttribute('href'),ROOT);
      const params=dest.searchParams;
      expect(dest.pathname).toBe('/contact.html');
      expect(params.get('product')).toBe(choice || 'Unitree Go2');
      expect(params.get('configuration')).toBe(choice || 'Unitree Go2');
      expect(params.get('request_type')).toBe('quote');
      expect(params.has('service')).toBe(false);
      expect(params.get('use_case')).toBe(choice ? '巡回・点検' : null);
      expect(params.get('message').includes('希望台数')).toBe(Boolean(choice));
      await quote.click();
      await expect(page.locator('form [name="product"]')).toHaveValue(choice || 'Unitree Go2');
      await expect(page.locator('form [name="source_service"]')).toHaveValue('');
      await expect(page.locator('form select[name="category"] option:checked')).toHaveText('見積依頼');
      await expect(page.locator('[data-prefill-notice]')).toContainText('お見積もり');
      if(choice) {
        await expect(page.locator('form [name="message"]')).toHaveValue(/希望台数：2台/);
        await expect(page.locator('form [name="use_case"]')).toHaveValue('巡回・点検');
      }
    });
  }
  test('R2 explicit university and PoC ' + width, async ({page})=>{
    await page.setViewportSize({width,height:900});
    for(const [service,category] of [['university-procurement','見積・大学購買'],['poc','PoC設計'],['technical-review','SDK・ROS・開発環境']]){
      await page.goto(ROOT+'/contact.html?service='+service);
      await expect(page.locator('form [name="source_service"]')).toHaveValue(service);
      await expect(page.locator('form [name="category"]')).toHaveValue(category);
    }
  });
}

// Synthetic acknowledgements only. Intercept every non-local request before
// navigating. The browser must never contact a real submission service.
for (const width of [1440, 390, 360]) {
  test('R2 receipt gate, recovery and draft ' + width, async ({page, context}) => {
    let attempts = 0;
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === ROOT && request.method() === 'GET') return route.continue();
      if (url.origin !== 'https://script.google.com' || request.method() !== 'POST')
        return route.abort();
      const data = new URLSearchParams(request.postData());
      attempts++;
      const receipt = { type:'aa8-inquiry-response', ok:true,
        responseToken:data.get('response_token'), inquiryId:attempts === 1 ? ' ' : 'TEST-ONLY-03' };
      const mock = attempts === 2 ? 'No reply' :
        '<script>parent.postMessage(' + JSON.stringify(receipt) + ', "' + ROOT + '")</script>';
      return route.fulfill({status:200,contentType:'text/html',body:mock});
    });
    // Exercise the production 20s timeout. A page-local virtual clock can
    // put a valid receipt in the future on the next document.
    test.setTimeout(60000);
    await page.goto(ROOT+'/contact-thanks.html?status=success');
    await expect(page.locator('[data-contact-receipt-number]')).toBeHidden();
    await expect(page.locator('[data-contact-receipt-heading]')).toContainText('確認できません');
    await page.setViewportSize({width,height:860});
    await page.goto(ROOT+'/contact.html?product=Unitree+Go2&request_type=quote');
    const form = page.locator('[data-contact-form]');
    const modal = page.locator('[data-contact-confirm]');
    const submit = form.locator('.contact-submit');
    const send = modal.locator('[data-confirm-send]');
    const alert = modal.locator('[data-confirm-error]');
    await expect(page.locator('body')).not.toContainText('メールアプリを開く');
    await submit.click();
    await expect(page.locator('[data-form-error]')).toBeVisible();
    for(const [name,value] of Object.entries({use_case:'QA',organization:'QA',name:'Test',email:'test@example.invalid'}))
      await form.locator('[name="'+name+'"]').fill(value);
    await form.locator('[name="privacy"]').check();
    await submit.click();
    await expect(modal).toBeVisible();
    expect(attempts).toBe(0);
    await send.click();
    await expect(alert).toBeInViewport();
    await expect(alert).toContainText('保持');
    await expect(send).toBeEnabled();
    await modal.locator('[data-confirm-back]').click();
    await expect(form.locator('[name="use_case"]')).toHaveValue('QA');
    await submit.click();
    await expect(alert).toBeHidden();
    await send.click();
    await expect.poll(()=>attempts).toBe(2);
    await expect(send).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(modal).toBeVisible();
    await send.evaluate(el => el.click());
    await expect(alert).toBeInViewport({timeout:23000});
    await expect(alert).toContainText('送信結果を確認できませんでした');
    expect(attempts).toBe(2);
    expect(await page.evaluate(()=>localStorage.getItem('airadmin8-contact-draft-v1'))).toBeTruthy();
    await send.click();
    // Existing thanks script removes the query by design. Check the screen, not URL parameters.
    await expect(page).toHaveURL(ROOT+'/contact-thanks.html');
    const number = page.locator('[data-contact-receipt-number]');
    await expect(number).toBeVisible();
    await expect(number).toContainText('TEST-ONLY-03');
    await expect(page.locator('[data-contact-receipt-heading]')).toContainText('受け付けました');
    const leadCount = () => page.evaluate(() => (window.dataLayer||[]).filter(e=>e[1]==='generate_lead').length);
    expect(await leadCount()).toBe(1);
    await page.reload();
    await expect(number).toContainText('TEST-ONLY-03');
    await expect(page.locator('[data-contact-receipt-heading]')).toContainText('直近');
    expect(await leadCount()).toBe(0);
    expect(attempts).toBe(3);
    expect(await page.evaluate(()=>localStorage.getItem('airadmin8-contact-draft-v1'))).toBeNull();
  });
}

// V1.3 R3. Keep the index alias as a separate request in the original URL matrix.
const routesR3 = require('../docs/governance/hp-ui-quality-contract-v1.json').r3Routes;
for (const width of [1440,390,360]) {
  test('R3 URL matrix ' + width, async ({page}, testInfo) => {
    test.setTimeout(240000);
    await page.setViewportSize({width,height:width===1440?900:844});
    // S014 is an external privacy redirect. Verify both targets, then render
    // its real noindex fallback locally without following the corporate site.
    const policy='https://www.air-admin8.co.jp/privacy-policy/';
    await page.route(ROOT+'/privacy.html',async route=>{
      const response=await route.fetch({maxRedirects:0});
      const html=await response.text();
      expect(response.status()).toBe(200);
      expect(html).toContain('content="0;url='+policy+'"');
      expect(html).toContain('window.location.replace("'+policy+'")');
      await route.fulfill({response,body:html.replace(/<meta http-equiv="refresh"[^>]*>/i,'')
        .replace('window.location.replace("'+policy+'");','')});
    });
    const audit=[], failures=[];
    const issues=[];
    page.on('pageerror', err=>issues.push(err.message));
    page.on('response', r=>{if (r.url().startsWith(ROOT) && r.status()>=400) issues.push(r.status()+' '+r.url())});
    expect(new Set(Object.values(routesR3)).size).toBe(92);
    for(const [id,path] of Object.entries(routesR3)) {
      issues.length=0;
      const r=await page.goto(ROOT+path,{waitUntil:'load'});
      const facts=await page.evaluate(async()=>{
        await document.fonts.ready;
        const badImgs=Array.from(document.images).filter(i=>i.getAttribute('src') && i.complete && !i.naturalWidth).map(i=>i.getAttribute('src'));
        return {title:document.title, h1:document.querySelectorAll('h1').length,
          overflow:document.documentElement.scrollWidth-window.innerWidth, badImgs,
          noindex:/noindex/i.test(document.querySelector('meta[name="robots"]')?.content||'')};
      });
      const entry={id,path,width,revision:process.env.PR_HEAD_SHA||'ISOLATED_LOCAL',
        run:process.env.GITHUB_RUN_ID||'local',job:process.env.GITHUB_JOB||'local',status:r.status(),...facts,issues:[...issues]};
      audit.push(entry);
      if(entry.status!==200 || !facts.title || facts.h1!==1 || facts.overflow>1 || facts.badImgs.length ||
         issues.length || (facts.noindex!==(id.startsWith('N')||id==='S014'))) failures.push(entry);
    }
    const body=JSON.stringify(audit,null,2);
    await testInfo.attach('r3-'+width+'.json',{body,contentType:'application/json'});
    if(process.env.R3_RESULTS) require('fs').writeFileSync(require('path').join(process.env.R3_RESULTS,'r3-'+width+'.json'),body);
    expect(failures).toEqual([]);
  });

  test('R3 TOP to quote and HIKARI consent '+width, async ({page})=>{
    await page.setViewportSize({width,height:width===1440?900:844});
    await page.goto(ROOT+'/');
    if (width <= 390) {
      const occluded=await page.locator('.r-news').evaluate(news=>{
        const box=document.getElementById('hk-launch').getBoundingClientRect();
        return [...news.children,...document.querySelectorAll('.r-finder>span a')].some(el=>{
          const b=el.getBoundingClientRect();
          return b.right>box.left && b.left<box.right && b.bottom>box.top && b.top<box.bottom;
        });
      });
      expect(occluded).toBe(false);
    }
    const cards=page.locator('article.research-product-card');
    await expect(cards).toHaveCount(4);
    for(const card of await cards.all()) await expect(card).toContainText('個別見積り');
    await page.locator('#unitree-g1-d .product-link').click();
    await page.locator('main a[href*="request_type=quote"]').first().click();
    await expect(page.locator('form [name="product"]')).toHaveValue('Unitree G1-D');
    await expect(page.locator('form select[name="category"] option:checked')).toHaveText('見積依頼');
    await page.goto(ROOT+'/');
    await page.locator('#unitree-go2-edu .product-link').click();
    await page.locator('#configuration').selectOption({label:'Unitree Go2 PRO'});
    await page.locator('#quantity').fill('2');
    await page.locator('#purpose').selectOption({label:'巡回・点検'});
    await page.locator('.go2-open').click();
    await page.locator('.go2-add[aria-label*="標準バッテリー"]').click();
    await page.locator('.go2-step input[aria-label*="標準バッテリー"]').fill('3');
    await page.locator('.go2-apply').click();
    await page.locator('main a[data-product-cta][href*="request_type=quote"]').click();
    await expect(page.locator('form [name="product"]')).toHaveValue('Unitree Go2 PRO');
    await expect(page.locator('form [name="message"]')).toHaveValue(/希望台数：2台/);
    await expect(page.locator('form [name="message"]')).toHaveValue(/標準バッテリー.*3本/);
    await expect(page.locator('form [name="use_case"]')).toHaveValue('巡回・点検');
    await page.goto(ROOT+'/');
    await page.locator('#r-assistant').click();
    const select=page.locator('#hk-plan select');
    const choices=page.locator('#hk-candidates input');
    await expect(choices).toHaveCount(0);
    await select.selectOption('mobile');await expect(choices).toHaveCount(1);
    await select.selectOption('arms');await expect(choices).toHaveCount(2);
    await choices.first().check();
    await page.locator('#hk-plan textarea').fill('双腕での記録テスト');
    await page.locator('#hk-review').click();
    await expect(page.locator('#hk-final')).toContainText('G1-D');
    expect(await page.evaluate(()=>sessionStorage.getItem('aa8-selected-task'))).toBeNull();
    await page.locator('#hk-edit').click();
    await page.locator('#hk-review').click();
    await page.locator('#hk-accept').click();
    await expect(page).toHaveURL(ROOT+'/contact.html?from_hikari=1');
    await expect(page.locator('form [name="product"]')).toHaveValue(/G1-D/);
    await expect(page.locator('form [name="use_case"]')).toHaveValue('双腕での記録テスト');
    await page.locator('[data-handoff-clear]').click();
    await expect(page.locator('form [name="product"]')).toHaveValue('');
    await expect(page.locator('form [name="use_case"]')).toHaveValue('');
  });
}

// WBS rows 39–42 in サイトマップ比較図. Both Factory browser jobs run the same
// journeys against their own build. No API, external navigation or real POST.
for (const width of [1440,390,360]) {
  test.describe('R3 customer routes '+width, () => {
    test.use({viewport:{width,height:width===1440?900:844},hasTouch:width<600,isMobile:width<600});
    test.beforeEach(async ({page}) => {
      await page.route('**/*',route => {
        const req=route.request();
        return req.method()==='GET' && new URL(req.url()).origin===ROOT ? route.fallback() : route.abort();
      });
    });
    const field=(page,name)=>page.locator('[data-contact-form] [name="'+name+'"]');
    const go=async(page,id)=>{
      await page.goto(ROOT+routesR3[id]);
      await expect(page.locator('main h1')).toHaveCount(1);
    };
    const follow=async(page,id,selector)=>{
      const link=page.locator(selector||('main a[href*="'+routesR3[id].split('/').pop()+'"]')).first();
      await expect(link).toBeVisible();
      await link.click();
      await expect.poll(()=>new URL(page.url()).pathname).toBe(routesR3[id]);
      await expect(page.locator('main h1')).toHaveCount(1);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    };

    test('E manufacturer to G1-D configuration',async({page})=>{
      await go(page,'S001');
      await follow(page,'S008','[data-guide="makers"]');
      await follow(page,'S010','#model-guide [data-model="unitree"]');
      await follow(page,'S015','#model-guide [data-model="unitree-g1-d"]');
      await follow(page,'S012','[data-guide="revision"]');
      await expect(field(page,'product')).toHaveValue(/G1-D/);
      await expect(field(page,'message')).toHaveValue(/ハンド/);
    });
    test('F battery support without inferred grade',async({page})=>{
      await go(page,'S013');
      await follow(page,'S017','[data-guide="owner-unitree-go2-edu"]');
      await expect(page.locator('#configuration')).toHaveValue('');
      await page.locator('.go2-open').click();
      await page.locator('.go2-add[aria-label*="標準バッテリー"]').click();
      await page.locator('.go2-apply').click();
      await follow(page,'N01','#go2-price-guide');
      await follow(page,'S012','#go2-estimate');
      await expect(field(page,'product')).toHaveValue('Unitree Go2');
      await expect(field(page,'message')).toHaveValue(/標準バッテリー/);
      await expect(field(page,'message')).toBeEditable();
    });
    test('G manufacturer change to Go2',async({page})=>{
      await go(page,'S008');
      await follow(page,'S010','#model-guide [data-model="unitree"]');
      await page.locator('#model-guide summary').filter({hasText:'仕様変更'}).click();
      await follow(page,'S017','#model-guide details a[href*="unitree-go2"]');
      await expect(page.locator('#model-guide')).toContainText('グレード');
      await follow(page,'S013','[data-guide="support"]');
      await follow(page,'S012','[data-guide="battery"]');
      await expect(field(page,'message')).toHaveValue(/追加電池/);
    });
    test('H guide access without subscription',async({page})=>{
      await go(page,'S006');
      const pdf=new URL(await page.locator('[data-guide="pdf"]').getAttribute('href'),page.url());
      expect(pdf.origin).toBe(ROOT);
      expect((await (await page.request.get(pdf.href)).body()).subarray(0,5).toString()).toBe('%PDF-');
      await expect(page.locator('[data-guide="film"]')).toBeVisible();
      await follow(page,'S002','[data-guide="select"]');
      await follow(page,'S012','[data-guide="lab-unitree-g1-d"]');
      await expect(field(page,'product')).toHaveValue(/G1-D/);
      await expect(field(page,'message')).toHaveValue(/University_Labs.pdf/);
      expect(await page.locator('[data-contact-form] input[type=checkbox]:checked').count()).toBe(0);
    });
    test('inspection: visit guide with model, quantity, battery, edit and return',async({page})=>{
      await go(page,'S003');
      await follow(page,'N03');
      await follow(page,'S017');
      await expect(page.locator('#purpose')).toHaveValue('巡回・点検');
      await page.locator('#configuration').selectOption({label:'Unitree Go2 PRO'});
      await page.locator('#quantity').fill('2');
      await page.locator('.go2-open').click();
      await page.locator('.go2-add[aria-label*="標準バッテリー"]').click();
      await page.locator('.go2-step input[aria-label*="標準バッテリー"]').fill('3');
      await page.locator('.go2-apply').click();
      await follow(page,'N01','#go2-price-guide');
      await expect(page.locator('#go2-review')).toContainText('2台');
      await follow(page,'S012','#go2-estimate');
      await expect(field(page,'source_service')).toHaveValue('');
      await expect(field(page,'product')).toHaveValue('Unitree Go2 PRO');
      await expect(field(page,'source_maker')).toHaveValue('Unitree');
      await expect(field(page,'use_case')).toHaveValue('巡回・点検');
      await expect(field(page,'message')).toHaveValue(/希望台数：2台/);
      await expect(field(page,'message')).toHaveValue(/標準バッテリー.*3本/);
      await expect(page.locator('[name=category] option:checked')).toHaveText('見積依頼');
      await field(page,'schedule').fill('納品希望日を相談');
      await field(page,'organization').fill('動作確認');
      await field(page,'name').fill('テスト担当');
      await field(page,'email').fill('qa@example.invalid');
      await field(page,'privacy').check();
      await page.locator('.contact-submit').click();
      await expect(page.locator('[data-confirm-summary]')).toContainText('納品希望日を相談');
      await page.locator('[data-confirm-back]').click();
      await expect(field(page,'product')).toHaveValue('Unitree Go2 PRO');
      await expect(field(page,'message')).toHaveValue(/標準バッテリー.*3本/);
      await expect(field(page,'schedule')).toHaveValue('納品希望日を相談');
      await field(page,'category').selectOption('PoC設計');
      await expect(field(page,'message')).not.toHaveValue(/バッテリー|希望台数|見積もり/);
      await expect(page.locator('[data-go2-options]')).toBeHidden();
      await page.reload();
      await expect(field(page,'message')).not.toHaveValue(/バッテリー|希望台数|見積もり/);
      await expect(field(page,'schedule')).toHaveValue('納品希望日を相談');
      await expect(field(page,'source_service')).toHaveValue('');
      await go(page,'N03');
      await follow(page,'S012','main a[href*="service=poc"]');
      await expect(field(page,'category')).toHaveValue('PoC設計');
      await expect(field(page,'message')).toHaveValue('');
      await expect(field(page,'product')).toHaveValue('');
    });

    test('education: explicit procurement, general intent, case and estimate',async({page})=>{
      await go(page,'S003'); await follow(page,'N06'); await follow(page,'S018');
      await follow(page,'S041','main a[href*="model=x2-edu"]');
      await follow(page,'S012','main a[href*="service=university-procurement"]');
      await expect(field(page,'product')).toHaveValue('AgiBot X2 EDU');
      await expect(field(page,'source_service')).toHaveValue('university-procurement');
      await expect(field(page,'source_maker')).toHaveValue('AgiBot');
      await expect(page.locator('[name=category] option:checked')).toHaveText('大学購買の見積依頼');
      await expect(field(page,'campus_type')).toHaveValue('');
      await field(page,'campus_type').selectOption('完成品');
      await field(page,'campus_groups').fill('4');
      await expect(field(page,'campus_units')).toHaveValue('');
      await field(page,'campus_units').fill('2');
      await field(page,'campus_docs').fill('学内書式');
      await field(page,'campus_date').fill('2027-03-01');
      await field(page,'use_case').fill('授業用');
      await field(page,'organization').fill('動作確認');
      await field(page,'name').fill('テスト担当');
      await field(page,'email').fill('qa@example.invalid');
      await field(page,'privacy').check();
      await page.locator('.contact-submit').click();
      for(const label of ['完成品','4班','2台','学内書式','2027-03-01'])
        await expect(page.locator('[data-confirm-summary]')).toContainText(label);
      await page.locator('[data-confirm-back]').click();
      await field(page,'category').selectOption('導入条件整理');
      await expect(field(page,'source_service')).toHaveValue('');
      await expect(field(page,'campus_docs')).toBeDisabled();
      await expect(field(page,'campus_docs')).toHaveValue('');
      await page.locator('.contact-submit').click();
      await expect(page.locator('[data-confirm-summary]')).not.toContainText('学内書式');
      await page.locator('[data-confirm-back]').click();
      await go(page,'N06'); await follow(page,'S012','main a[href*="service=use-case-review"]');
      await expect(field(page,'category')).toHaveValue('導入条件整理');
      await expect(field(page,'product')).toHaveValue('');
      await go(page,'S005');
      await expect(page.locator('main h1')).toContainText('大学研究室');
      await follow(page,'S042');
      await expect(page.locator('.case-caution')).toContainText('未確認');
      await follow(page,'S041'); await follow(page,'S012','main a[href*="service=university-procurement"]');
      await expect(field(page,'product')).toHaveValue('');
      await go(page,'S004');await follow(page,'N05');await follow(page,'S007');
      await go(page,'N05'); await follow(page,'S012','main a[href*="request_type=quote"]');
      await expect(page.locator('[name=category] option:checked')).toHaveText('見積依頼');
      await expect(field(page,'source_service')).toHaveValue('');
      await expect(field(page,'use_case')).toHaveValue(/納期/);
    });

    test('bimanual: compare, remove, reselect, ask without chat',async({page})=>{
      await go(page,'S052'); await follow(page,'S040'); await follow(page,'S016');
      await follow(page,'S002','main a[href$="compare=unitree-g1-d,agibot-g2"]');
      await expect(page.locator('#research-pair')).toBeVisible();
      await page.locator('[data-compare-clear]').click();
      await expect(page.locator('#research-pair')).toBeHidden();
      await go(page,'S016');await follow(page,'S002','main a[href$="compare=unitree-g1-d,agibot-g2"]');
      await follow(page,'S012','#research-pair .primary');
      await expect(field(page,'category')).toHaveValue('製品比較・選定');
      await expect(field(page,'product')).toHaveValue('Unitree G1-D / AgiBot G2');
      await expect(field(page,'source_maker')).toHaveValue('Unitree / AgiBot');
      await expect(field(page,'use_case')).toHaveValue(/双腕/);
      await page.locator('[data-edit-models] button').filter({hasText:'AgiBot G2'}).click();
      await expect(field(page,'product')).toHaveValue('Unitree G1-D');
      await expect(field(page,'source_product')).toHaveValue('Unitree G1-D');
      await expect(field(page,'source_maker')).toHaveValue('Unitree');
      await expect(field(page,'source_service')).toHaveValue('');
      await page.locator('[data-edit-models] button').click();
      await expect(field(page,'source_product')).toHaveValue('');
      await expect(field(page,'source_maker')).toHaveValue('');
      await field(page,'product').fill('機種未定');
      await expect(field(page,'source_product')).toHaveValue('');
      await expect(field(page,'source_maker')).toHaveValue('');
      await go(page,'S015');await follow(page,'N02');await follow(page,'S012');
      await expect(field(page,'product')).toHaveValue('Unitree G1-D');
      await go(page,'S016');await follow(page,'S036');
    });

    test('technical search: both SDKs and an undecided inquiry',async({page})=>{
      await go(page,'S072'); await follow(page,'S034'); await follow(page,'S017');
      await follow(page,'S012','main a[data-product-cta][href*="service=technical-review"]');
      await expect(field(page,'product')).toHaveValue('Unitree Go2');
      await expect(field(page,'category')).toHaveValue('SDK・ROS・開発環境');
      await go(page,'S072'); await follow(page,'S038'); await follow(page,'S018');
      await follow(page,'S012','main a[href*="service=technical-review"]');
      await expect(field(page,'category')).toHaveValue('SDK・ROS・開発環境');
      await expect(field(page,'product')).toHaveValue(/X2 EDU/);
      await expect(field(page,'source_maker')).toHaveValue('AgiBot');
      await go(page,'S006'); await follow(page,'S012','main a[href*="service=technical-review"]');
      await expect(field(page,'category')).toHaveValue('SDK・ROS・開発環境');
      await expect(field(page,'source_maker')).toHaveValue('');
      await expect(field(page,'product')).toHaveValue('');
      await go(page,'S043');
      await expect(page.locator('.term-card a[href^="glossary/"]')).toHaveCount(43);
      await expect(page.locator('.term-card p a')).toHaveCount(34);
      for(const [id,limit] of [['S006',width===1440?510:890],['S004',width===1440?570:980]]) {
        await go(page,id);
        const hero=page.locator('main > section').first();
        await page.evaluate(()=>document.fonts.ready);
        expect(await hero.evaluate(el=>el.getBoundingClientRect().height)).toBeLessThanOrEqual(limit);
      }
      await go(page,'S006'); await follow(page,'S040'); await follow(page,'S012');
      await expect(field(page,'product')).toHaveValue('');
      await expect(field(page,'category')).toHaveValue('VLA・模倣学習データ収集');
      await expect(field(page,'source_maker')).toHaveValue('');
    });

    test('HIKARI: explicit topic, opt in, cancel, empty candidate and manual fallback',async({page})=>{
      await go(page,'N03');await follow(page,'S087','main a[href*="select=inspection"]');
      await expect(page.locator('#hk-plan select')).toHaveValue('inspection');
      const choices=page.locator('#hk-candidates input');
      await expect(choices).toHaveCount(1);await expect(choices).not.toBeChecked();
      await choices.check();await page.locator('#hk-plan textarea').fill('巡回と読取りを検討');
      await page.locator('#hk-review').click();
      await expect(page.locator('#hk-final')).toContainText('Unitree Go2');
      expect(await page.evaluate(()=>sessionStorage.getItem('aa8-selected-task'))).toBeNull();
      await page.locator('#hk-accept').click();
      await expect(page).toHaveURL(ROOT+'/contact.html?from_hikari=1');
      await expect(field(page,'product')).toHaveValue('Unitree Go2');
      await expect(field(page,'use_case')).toHaveValue('巡回と読取りを検討');
      await expect(field(page,'source_maker')).toHaveValue('Unitree');
      await page.locator('[data-handoff-clear]').click();
      await expect(field(page,'product')).toHaveValue('');
      await expect(page.locator('[data-go2-options]')).toBeHidden();
      await expect(field(page,'source_maker')).toHaveValue('');
      await go(page,'N06');await follow(page,'S087','main a[href*="select=education"]');
      await expect(page.locator('#hk-plan select')).toHaveValue('education');
      await expect(choices).toHaveCount(1); await expect(choices).not.toBeChecked();
      await expect(page.locator('#hk-task-question')).toContainText('実習');
      await page.locator('#hk-plan textarea').fill('班ごとに実習');
      await page.locator('#hk-plan select').selectOption('inspection');
      await expect(page.locator('#hk-plan textarea')).toHaveValue('');
      await expect(page.locator('#hk-task-question')).toContainText('夜間');
      await page.locator('#hk-plan select').selectOption('');
      await expect(choices).toHaveCount(0);await page.locator('#hk-cancel').click();
      await follow(page,'S012','#hk-handoff a[href="contact.html"]');
      await expect(field(page,'product')).toHaveValue('');
      await expect(field(page,'source_service')).toHaveValue('');
    });
  });
}

// Check the surrounding CTA copy too. Global typography can override the heading.
for (const width of [1440, 390, 360]) {
  test('MASTER compact CTA contrast ' + width, async ({ page }) => {
    test.setTimeout(120000);
    await page.route('**/*', route => route.request().url().startsWith(ROOT + '/') ? route.continue() : route.abort());
    await page.setViewportSize({ width, height: 900 });
    for (const route of ["about","cases","cases/keio-selection","checklist","products","support","support/university-procurement","use-cases","use-cases/vla-data-collection","manufacturers","manufacturers/agibot","manufacturers/unitree","resources"]) {
      await page.goto(ROOT + '/' + route + '.html', { waitUntil: 'domcontentloaded' });
      const band = page.locator('main > section.dark');
      await expect(band, route).toBeVisible();
      await expect(band, route).toHaveCSS('background-color', 'rgb(0, 105, 181)');
      const link = band.locator('a.button');
      await expect(link, route).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(link, route).toHaveCSS('color', 'rgb(0, 105, 181)');
      expect((await link.boundingBox()).height, route).toBeGreaterThanOrEqual(44);
      const colors = await band.locator('h2, p').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).color));
      expect(colors, route).toEqual(Array(3).fill('rgb(255, 255, 255)'));
    }
  });
}
