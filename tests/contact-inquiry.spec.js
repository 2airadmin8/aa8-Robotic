const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:4173';
const API = '**/macros/s/**/exec';

async function fillForm(page, suffix = 'A') {
  await page.goto(BASE + '/contact.html');
  await page.locator('[name="category"]').selectOption('導入条件整理');
  await page.locator('[name="use_case"]').fill('Automated QA ' + suffix);
  await page.locator('[name="organization"]').fill('AirAdmin8 QA (internal)');
  await page.locator('[name="name"]').fill('Internal QA');
  await page.locator('[name="email"]').fill('qa@example.com');
  await page.locator('[name="privacy"]').check();
  await page.locator('[data-contact-form] button[type="submit"]').click();
  await expect(page.locator('[data-contact-confirm]')).toHaveJSProperty('open', true);
}
async function submit(page) {
  await page.locator('[data-confirm-send]').click();
}
function reply(token, id, ok = true) {
  return `<!doctype html><script>window.top.postMessage(${JSON.stringify({
    type: 'aa8-inquiry-response', ok, inquiryId: id, responseToken: token,
  })}, ${JSON.stringify(BASE)})</script>`;
}
test('SP and PC: form renders, privacy links to corporate policy', async ({ page }) => {
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(BASE + '/contact.html');
    await expect(page.locator('[data-contact-form]')).toBeVisible();
    await expect(page.locator('.privacy-consent a')).toHaveAttribute('href', 'https://www.air-admin8.co.jp/privacy-policy/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBeTruthy();
  }
});
test('two distinct inquiries in same tab produce different tokens', async ({ page }) => {
  const tokens = [];
  await page.route(API, async route => {
    const data = new URLSearchParams(route.request().postData() || '');
    tokens.push(data.get('submission_token'));
    await route.fulfill({ status: 200, contentType: 'text/html',
      body: reply(data.get('response_token'), 'INQ-QA-' + tokens.length) });
  });
  await fillForm(page, 'first');
  await submit(page);
  await expect(page).toHaveURL(/contact-thanks\.html/);
  await fillForm(page, 'second');
  await submit(page);
  await expect(page).toHaveURL(/contact-thanks\.html/);
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).toBeTruthy();
  expect(tokens[1]).not.toBe(tokens[0]);
});
test('failed request retains draft and token; retry uses same token', async ({ page }) => {
  const tokens = [];
  await page.route(API, async route => {
    const data = new URLSearchParams(route.request().postData() || '');
    tokens.push(data.get('submission_token'));
    await route.fulfill({ status: 200, contentType: 'text/html',
      body: reply(data.get('response_token'), tokens.length === 1 ? '' : 'INQ-QA-RETRY', tokens.length > 1) });
  });
  await fillForm(page);
  await submit(page);
  await expect(page.locator('[data-confirm-send]')).toBeEnabled();
  await expect(page.locator('[data-contact-confirm][open] [data-confirm-error]')).toBeVisible();
  expect(page.url()).toContain('contact.html');
  await submit(page);
  await expect(page).toHaveURL(/contact-thanks\.html/);
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).toBe(tokens[1]);
});
for (const width of [1440, 390, 360]) {
  test('MASTER confirm states and repeated click during sending produces one request / ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.route('**/*', route => route.request().url().startsWith(BASE + '/') ? route.continue() : route.abort());
    const tokens = [];
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route(API, async route => {
      const data = new URLSearchParams(route.request().postData() || '');
      tokens.push(data.get('submission_token'));
      const first = tokens.length === 1;
      if (first) await pending;
      await route.fulfill({ status: 200, contentType: 'text/html',
        body: reply(data.get('response_token'), first ? '' : 'INQ-QA-ONE', !first) });
    });
    await fillForm(page);
    const send = page.locator('[data-confirm-send]');
    const back = page.locator('[data-confirm-back]');
    const dialog = page.locator('[data-contact-confirm]');
    const blue = 'rgb(0, 105, 181)';
    await page.mouse.move(1, 1);
    await expect(send).toHaveCSS('background-color', blue);
    await expect(send).toHaveCSS('color', 'rgb(255, 255, 255)');
    for (const button of [back, send]) {
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await back.hover();
    await expect(back).toHaveCSS('background-color', 'rgb(244, 248, 250)');
    await send.hover();
    await expect(send).toHaveCSS('background-color', 'rgb(51, 51, 51)');
    await page.mouse.move(1, 1);
    await back.focus();
    await page.keyboard.press('Tab');
    await expect(send).toBeFocused();
    await expect(send).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    try {
      await expect.poll(() => tokens.length).toBe(1);
      await expect(send).toBeDisabled();
      await expect(back).toBeDisabled();
      await expect(send).toHaveAttribute('aria-busy', 'true');
      await expect(send).toHaveText('送信中…');
      await expect(send).toHaveCSS('opacity', '1');
      await expect(send).toHaveCSS('background-color', blue);
      await expect(back).toHaveCSS('cursor', 'not-allowed');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await send.evaluate(button => button.click());
      await send.dispatchEvent('click');
      await back.dispatchEvent('click');
      await page.locator('[data-contact-form]').evaluate(form => form.requestSubmit());
      await expect(dialog).toHaveJSProperty('open', true);
      await expect(send).toBeDisabled();
      expect(tokens).toHaveLength(1);
    } finally { release(); }
    await expect(dialog.locator('[data-confirm-error]')).toBeVisible();
    await expect(send).toBeEnabled();
    await expect(send).toBeFocused();
    await expect(send).toHaveAttribute('aria-busy', 'false');
    await expect(back).toBeEnabled();
    await expect(page.locator('[name="use_case"]')).toHaveValue('Automated QA A');
    await submit(page);
    await expect(page).toHaveURL(/contact-thanks\.html/);
    expect(tokens[0]).toBeTruthy();
    expect(tokens).toEqual([tokens[0], tokens[0]]);
  });
}
// PM_PREFILL regression: verify actual acquisition handoff, not just HTTP 200.
// Never submit the form or call the live Apps Script endpoint.
const pmPrefillBase = (process.env.PM_CONTACT_BASE_URL || BASE).replace(/\/$/, '');
for (const entry of [
  { query: '?product=Unitree%20G1', category: '導入条件整理', product: 'Unitree G1' },
  { query: '?product=Unitree%20G1-D', category: '導入条件整理', product: 'Unitree G1-D' },
  { query: '?theme=data', category: 'VLA・模倣学習データ収集', product: '' },
  { query: '?product=AgiBot%20G2&service=multi-brand-comparison&theme=data', category: '製品比較・選定', product: 'AgiBot G2' },
  { query: '?theme=use-case-review', category: '導入条件整理', product: '' },
  { query: '', category: '', product: '' },
]) {
  test('PM_PREFILL source context '+(entry.query||'plain'), async ({ page }) => {
    await page.goto(pmPrefillBase+'/contact.html'+entry.query, {waitUntil:'networkidle'});
    const form=page.locator('[data-contact-form]');
    await expect(form.locator('[name="category"]')).toHaveValue(entry.category);
    await expect(form.locator('[name="product"]')).toHaveValue(entry.product);
    if (entry.product) {
      await expect(form.locator('[name="source_product"]')).toHaveValue(entry.product);
    }
    const sourceTheme = new URLSearchParams(entry.query).get('theme') || '';
    await expect(form.locator('[name="source_theme"]')).toHaveValue(sourceTheme);
    await expect(page.locator('[data-contact-confirm]')).not.toHaveJSProperty('open',true);
  });
}
test('PM_PREFILL product-only context isolates unrelated legacy drafts',async({page})=>{
  await page.addInitScript(()=>{
    if(!window.localStorage.getItem('airadmin8-contact-draft-v1')) {
      window.localStorage.setItem('airadmin8-contact-draft-v1',
        JSON.stringify({savedAt:Date.now(),values:{category:'見積・大学購買'}}));
    }
  });
  await page.goto(pmPrefillBase+'/contact.html?product=Unitree%20G1',{waitUntil:'networkidle'});
  await expect(page.locator('[name="category"]')).toHaveValue('導入条件整理');
  await expect(page.locator('[name="product"]')).toHaveValue('Unitree G1');
});

// PM_RECEIPT production regression: receipt page must not claim an accepted
// inquiry without both success status and the form's actual inquiry_id key.
// Analytics requests are blocked: tests MUST NOT record fake conversions.
const pmReceiptBase = (process.env.PM_RECEIPT_BASE_URL || BASE).replace(/\/$/, '');
for (const width of [1440, 390]) {
  for (const query of ['', '?status=success', '?status=success&id=OLD-KEY', '?inquiry_id=INQ-NO-STATUS','?status=success&inquiry_id=UNVERIFIED']) {
    test('PM_RECEIPT unverified arrival stays neutral '+width+' '+(query||'(direct)'), async ({page}) => {
      await page.setViewportSize({width,height:900});
      await page.route(/googletagmanager[.]com|google-analytics[.]com|google[.]com/, route=>route.abort());
      const response=await page.goto(pmReceiptBase+'/contact-thanks.html'+query,{waitUntil:'networkidle'});
      expect(response.status()).toBe(200);
      await expect(page.locator('[data-contact-receipt-heading]')).toHaveText('受付結果を確認できません。');
      await expect(page.locator('[data-contact-receipt-link]')).toHaveAttribute('href','/contact.html');
      const leadEvents=await page.evaluate(()=>(window.dataLayer||[]).map(x=>Array.from(x)).filter(x=>x[0]==='event'&&x[1]==='generate_lead'));
      expect(leadEvents).toHaveLength(0);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    });
  }
  test('PM_RECEIPT confirmed success uses inquiry_id and never an empty lead event '+width,async({page})=>{
    await page.setViewportSize({width,height:900});
      await page.route(/googletagmanager[.]com|google-analytics[.]com|google[.]com/, route=>route.abort());
    await page.route(API, async route=>{
      const data=new URLSearchParams(route.request().postData());
      await route.fulfill({status:200,contentType:'text/html',body:reply(data.get('response_token'),'PM-QA-NOT-SUBMITTED')});
    });
    await fillForm(page,'receipt');
    await submit(page);
    await expect(page).toHaveURL(BASE+'/contact-thanks.html');
    await expect(page.locator('[data-contact-receipt-heading]')).toHaveText('お問い合わせを受け付けました。');
    await expect(page.locator('[data-contact-receipt-link]')).toHaveAttribute('href','/');
    const events=await page.evaluate(()=>(window.dataLayer||[]).map(x=>Array.from(x)).filter(x=>x[0]==='event'&&x[1]==='generate_lead'));
    expect(events).toHaveLength(1);
    expect(events[0][2].inquiry_id).toBe('PM-QA-NOT-SUBMITTED');
    expect(page.url()).toBe(pmReceiptBase+'/contact-thanks.html');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    // Refresh after stripping query keeps the accepted screen but cannot create a second fake lead event.
    await page.reload({waitUntil:'networkidle'});
    await expect(page.locator('[data-contact-receipt-heading]')).toHaveText('直近のお問い合わせの受付内容です。');
    const secondEvents=await page.evaluate(()=>(window.dataLayer||[]).map(x=>Array.from(x)).filter(x=>x[0]==='event'&&x[1]==='generate_lead'));
    expect(secondEvents).toHaveLength(0);
  });
}

for (const width of [1440, 390, 360]) {
  test('Vercel review: no live intake or paid chat at ' + width, async ({ page }) => {
    const path = require('node:path');
    const site = process.env.AA8_FIXTURE_ROOT || path.resolve(process.cwd(), '_site');
    const origin = 'https://review-only.vercel.app';
    const sent = [];
    await page.setViewportSize({width, height: 900});
    await page.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method() !== 'GET') { sent.push(url.hostname); return route.abort(); }
      if (url.origin !== origin) return route.abort();
      const file = path.resolve(site, url.pathname.slice(1) || 'index.html');
      if (!file.startsWith(site + path.sep) || !require('node:fs').existsSync(file)) return route.abort();
      return route.fulfill({path: file});
    });
    await page.goto(origin + '/');
    await page.locator('#hk-launch').click();
    await page.locator('#hk-question').fill('個別見積りを相談したい');
    await page.locator('#hk-form button').click();
    await expect(page.locator('#hk-log')).toContainText('自由回答を停止');
    await expect(page.locator('#hk .hk-biz-contact')).toHaveAttribute('href','/contact.html');
    await page.locator('#hk .hk-biz-contact').click();
    await expect(page).toHaveURL(origin + '/contact.html');
    await page.goto(origin + '/contact.html');
    await page.locator('[name="category"]').selectOption('導入条件整理');
    for (const [field, value] of Object.entries({use_case:'Review only', organization:'QA', name:'Preview', email:'qa@example.invalid'})) {
      await page.locator('[name="' + field + '"]').fill(value);
    }
    await page.locator('[name="privacy"]').check();
    await page.locator('[data-contact-form] button[type="submit"]').click();
    await expect(page.locator('[data-contact-confirm]')).toHaveJSProperty('open', true);
    await expect(page.locator('[data-confirm-summary]')).toContainText('Review only');
    await expect(page.locator('[data-confirm-send]')).toBeDisabled();
    await page.locator('[data-confirm-send]').dispatchEvent('click');
    await expect(page.locator('[data-contact-confirm]')).toHaveJSProperty('open', true);
    await expect(page.locator('iframe[name^="aa8"]')).toHaveCount(0);
    await page.locator('[data-confirm-back]').click();
    await expect(page.locator('[name="use_case"]')).toHaveValue('Review only');
    expect(sent).toEqual([]);
  });
}

for (const width of [1440, 390, 360, 320]) {
  test('MASTER manual fields survive confirmation, edit and immediate reload / ' + width, async ({ page }) => {
    const posts = [];
    await page.route('**/*', route => {
      const request = route.request();
      if (request.method() === 'POST') posts.push(request.url());
      return request.method() === 'GET' && request.url().startsWith(BASE + '/') ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width, height: 850 });
    await page.goto(BASE + '/contact.html?service=university-procurement');
    const field = key => page.locator('[data-contact-form] [name="' + key + '"]');
    const labels = page.locator('#contact-form label:visible');
    const failures = await labels.evaluateAll(items => items.filter(label => {
      const input = label.querySelector('input,textarea,select');
      if (!input || !input.name || input.closest('[data-go2-options]')) return false;
      return !label.innerText.includes(input.required ? '必須' : '任意') ||
        label.scrollWidth > label.clientWidth + 1 || label.getBoundingClientRect().right > innerWidth+1;
    }).map(label=>label.innerText.slice(0,30)));
    expect(failures).toEqual([]);
    const values = {product:'Unitree G1-D', use_case:'研究用\n動作の比較', organization:'QA', name:'Test',
      email:'qa@example.com', campus_docs:'学内書式', message:'一行目\n二行目'};
    for (const [name, value] of Object.entries(values)) await field(name).fill(value);
    await field('campus_type').selectOption('組立キット');
    await field('budget').selectOption('100〜300万円');
    await field('privacy').check();
    for (const note of ['一行目\n二行目','編集後\n手入力を保持']) {
      await field('message').fill(note);
      await page.locator('.contact-submit').click();
      await expect(page.locator('[data-confirm-summary]')).toContainText(note);
      await page.locator('[data-confirm-back]').click();
      await expect(page.locator('[data-contact-confirm]')).not.toBeVisible();
      await expect(field('message')).toHaveValue(note);
      await expect(field('campus_type')).toHaveValue('組立キット');
      await expect(field('budget')).toHaveValue('100〜300万円');
      await expect(field('use_case')).toHaveValue(values.use_case);
      await expect(field('product')).toHaveValue(values.product);
    }
    await field('message').fill('直前の編集');
    await page.reload();
    await expect(field('message')).toHaveValue('直前の編集');
    await expect(field('privacy')).not.toBeChecked();
    await expect(field('budget')).toHaveValue('100〜300万円');
    await expect(field('campus_docs')).toHaveValue('学内書式');
    expect(posts).toEqual([]);
  });
}
