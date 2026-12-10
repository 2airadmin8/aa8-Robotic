// P1 regression: one shared layout source and one contact prefill system
// across all 13 product pages. Never submit an actual inquiry.
const { test, expect } = require('@playwright/test');
const master = require('../data/products.json');
const ROOT = 'http://127.0.0.1:4173';
const PUBLIC = 'https://robotics.air-admin8.co.jp';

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
            expected: row.matches(category) ? neutral[2] : (i % 2 ? neutral[1] : neutral[0]),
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
const origin='http://127.0.0.1:4173';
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
