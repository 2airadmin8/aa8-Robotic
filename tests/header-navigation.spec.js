const { test, expect } = require('@playwright/test');

test('shared footer support target and 360px menu lock', async ({ page }) => {
  await page.setViewportSize({width:360, height:740});
  for (const path of ['/index.html', '/glossary.html']) {
    await page.goto('http://127.0.0.1:4173' + path);
    const footer = page.locator('footer[data-shared-layout]');
    await expect(footer.getByRole('link', {name:'購入後の方へ'})).toHaveJSProperty('href','http://127.0.0.1:4173/support.html#after-purchase');
    await expect(footer.getByRole('link', {name:'用語集'})).toHaveCount(2);
    const menu = page.locator('.site-header .menu');
    if (path === '/glossary.html') await page.evaluate(() => scrollTo({top:410,behavior:'instant'}));
    await menu.click();
    await expect(menu).toBeInViewport();
    await expect(page.locator('.site-header .nav')).toBeVisible();
    const y = await page.evaluate(() => scrollY);
    await page.mouse.move(180, 400);
    await page.mouse.wheel(0, 550);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => [scrollY, document.documentElement.scrollWidth])).toEqual([y,360]);
    if (path === '/glossary.html') {
      expect(y).toBe(410);
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator('.site-header .nav a').last()).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(menu).toBeFocused();
    }
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => scrollY)).toBe(y);
    await expect(menu).toBeFocused();
    await footer.getByRole('link', {name:'購入後の方へ'}).click();
    await expect(page.locator('#after-purchase')).toBeInViewport();
  }
});

const pages = ['/index.html', '/support.html', '/glossary.html', '/products/unitree-g1.html'];

for (const path of pages) {
  test.describe(`header navigation ${path}`, () => {
    test('SP: menu opens, is usable, and closes', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`http://127.0.0.1:4173${path}`, { waitUntil: 'networkidle' });

      const menu = page.locator('.site-header .menu');
      const nav = page.locator('.site-header .nav');
      const lastLink = nav.locator('a').last();

      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(nav).toBeHidden();

      const quick = page.locator('.site-header .utility-contact');
      await expect(quick).toBeVisible();
      await expect(quick).toHaveText('見積・相談');
      expect(new URL(await quick.getAttribute('href'), page.url()).pathname).toBe('/contact.html');
      await quick.focus();
      await page.keyboard.press('Tab');
      await expect(menu).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
      await expect(nav).toBeVisible();
      await expect(lastLink).toBeVisible();

      const navBox = await nav.boundingBox();
      expect(navBox).not.toBeNull();
      expect(navBox.x).toBeGreaterThanOrEqual(0);
      expect(navBox.y).toBeGreaterThanOrEqual(0);
      expect(navBox.width).toBeLessThanOrEqual(390);

      await page.keyboard.press('Tab');
      await expect(nav.locator('a').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toBeFocused();
      await expect(quick).toBeVisible();
      await menu.click();
      await expect(nav).toBeVisible();
      await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(nav).toBeHidden();
    });

    test('PC: navigation is visible and menu button is hidden', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`http://127.0.0.1:4173${path}`, { waitUntil: 'networkidle' });

      await expect(page.locator('.site-header .nav')).toBeVisible();
      await expect(page.locator('.site-header .menu')).toBeHidden();
      await expect(page.locator('.site-header .utility-contact')).toBeHidden();
    });
  });
}

test('mother corporate breakpoint contract: 1023 SP, 1024 PC', async ({ page }) => {
  await page.setViewportSize({ width: 1023, height: 844 });
  await page.goto('http://127.0.0.1:4173/index.html', { waitUntil: 'networkidle' });
  await expect(page.locator('.site-header .menu')).toBeVisible();
  await expect(page.locator('.site-header .nav')).toBeHidden();

  await page.setViewportSize({ width: 1024, height: 844 });
  await expect(page.locator('.site-header .menu')).toBeHidden();
  await expect(page.locator('.site-header .nav')).toBeVisible();
});

test('legacy repository-prefix product URL redirects to the current URL', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/aa8-Robotic/products/tianji-marvin.html');
  await expect(page).toHaveURL('https://robotics.air-admin8.co.jp/products/tianji-marvin.html');
});

// G1 must render the same site-owned header and footer as the Robotics homepage,
// not page-specific lookalikes. Check real computed geometry at PC and SP widths.
for (const width of [1440, 390]) {
  test(`G1 common header/footer parity at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const measure = async (path) => {
      await page.goto(`http://127.0.0.1:4173${path}`, { waitUntil: 'networkidle' });
      return page.evaluate(() => {
        const measureNode = (selector) => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const computed = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            width: Math.round(r.width), height: Math.round(r.height),
            display: computed.display, color: computed.color,
            background: computed.backgroundColor, position: computed.position
          };
        };
        return {
          headerCount: document.querySelectorAll('header.site-header[data-shared-layout="header"]').length,
          footerCount: document.querySelectorAll('footer.footer[data-shared-layout="footer"]').length,
          header: measureNode('.site-header'),
          headerInner: measureNode('.site-header .header-inner'),
          footer: measureNode('footer.footer'),
          footerGrid: measureNode('.footer .footer-grid'),
          navigation: [...document.querySelectorAll('.site-header .nav a')].map(x => x.textContent.trim()),
          footerLinks: [...document.querySelectorAll('.footer .footer-links a')].map(x => x.textContent.trim())
        };
      });
    };
    const home = await measure('/index.html');
    const g1 = await measure('/products/unitree-g1.html');
    // At distinct page loads Chrome can round a tall Noto Sans footer by
    // exactly 1px. Never waive link/text/layout/color parity; only compare
    // the two measured block heights within the rendering precision.
    // This retains independent CSS/font/color and shared shell assertions.
    for (const key of ['footer','footerGrid']) {
      const difference = Math.abs(g1[key].height - home[key].height);
      expect(difference, key + ' height mismatch').toBeLessThanOrEqual(1);
      delete g1[key].height;
      delete home[key].height;
    }
    expect(g1).toEqual(home);
    expect(g1.headerCount).toBe(1);
    expect(g1.footerCount).toBe(1);
  });
}


// Issue #138: actual G1+ -> inquiry handoff must never fetch retired GitHub Pages assets.
// This test checks navigation and prefilling only: it MUST NOT submit a real inquiry.
for (const width of [1440, 390]) {
  test(`Issue138 G1+ inquiry zero legacy asset 404 at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height:900});
    const brokenAssets=[], pageErrors=[];
    page.on('response', response => {
      const url=new URL(response.url());
      if (url.origin === 'http://127.0.0.1:4173' && response.status() >= 400)
        brokenAssets.push({path:url.pathname, status:response.status()});
    });
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto('http://127.0.0.1:4173/products/unitree-g1-plus.html',
      {waitUntil:'networkidle'});
    await page.locator('.g1-hero-ctas .g1-button.primary').click();
    await expect(page).toHaveURL(/\/contact\.html\?product=/);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[name="source_product"]')).toHaveValue('Unitree G1+');
    await expect(page.locator('[name="product"]')).toHaveValue('Unitree G1+');
    // A general research/implementation inquiry must not be misclassified as a purchase.
    await expect(page.locator('[name="source_service"]')).toHaveValue('');
    await expect(page.locator('[name="source_maker"]')).toHaveValue('Unitree');
    await expect(page.locator('[name="category"]')).toHaveValue('導入条件整理');
    await expect(page.locator('#contact-form')).toBeVisible();
    await expect(page.locator('script[src*="analytics-events.js"]')).toHaveCount(1);
    await expect(page.locator('script[src*="/seo.js"]')).toHaveCount(0);
    expect(await page.evaluate(() =>
      [...document.scripts].some(s=>s.src.includes('/aa8-Robotic/assets/')))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width + 1);
    expect(brokenAssets).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}
