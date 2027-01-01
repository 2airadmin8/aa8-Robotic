// Exact mother-site Corporate V1 opt-in regression.
// Browser rewrites ONLY the temporary response body class; no published page is modified.
const { test, expect } = require('@playwright/test');
const BASE = 'http://127.0.0.1:4173';
const mirror = require('../ops/brand-preview/figma-product-v33-tokens.json');
const {color, typography, dimension} = mirror;
const baseTokens = {
  'corp-primary': color.brand.primary, 'corp-deep': color.brand.deep, 'corp-teal': color.brand.teal,
  'corp-ink': color.text.body, 'corp-paper': color.surface.page, 'corp-footer': color.surface.footer,
  'v33-spec-white': color.spec.header, 'v33-spec-group': color.spec.category,
  'v33-spec-stripe': color.spec.even, 'v33-spec-border': color.spec.border, 'v33-spec-ink': color.spec.ink,
  'corp-font-ja': typography.family.japanese, 'corp-font-latin': typography.family.latin,
  'corp-font-serif': typography.family.serif, 'corp-header-cta-radius': dimension.headerContactRadius,
  'corp-header-cta-width': dimension.headerContactWidth, 'corp-header-cta-height': dimension.headerContactHeight,
  'corp-footer-radius': dimension.footerPanelRadius, 'corp-footer-radius-sp': dimension.footerPanelRadiusSP
};
for (const width of [1440,360,320]) {
  test('G1 V3.3 variable values and specification rows ' + width, async ({page}) => {
    await page.setViewportSize({width,height:844});
    await page.goto(BASE+'/products/unitree-g1.html',{waitUntil:'domcontentloaded'});
    const values = await page.evaluate(keys => keys.map(k =>
      getComputedStyle(document.documentElement).getPropertyValue('--aa8-'+k).trim()), Object.keys(baseTokens));
    Object.values(baseTokens).forEach((token,i) => {
      expect(values[i].split(',')[0].replace(/"/g,'').toLowerCase()).toBe(token.$value.toLowerCase());
    });
    expect(color.spec.odd.$value).toBe(color.spec.header.$value);
    const table=page.locator('#specifications table.g1-spec-table');
    await expect(table.locator('thead th')).toHaveText(['モデル','G1','G1 EDU']);
    const rows=table.locator('tbody tr:not(.g1-spec-group)');
    await expect(rows).toHaveCount(28);
    const failures=await rows.evaluateAll((rows,sp)=>rows.flatMap((r,i)=>{
      const cells=[...r.cells];
      const invalid=cells.some((c,j)=>{
        const rect=c.getBoundingClientRect();
        return !c.textContent.trim() || rect.width===0 || rect.right>innerWidth+1 ||
          c.scrollWidth>c.clientWidth+1 || getComputedStyle(c).color!=='rgb(51, 51, 51)' ||
          (sp && j && JSON.parse(getComputedStyle(c,'::before').content)!==['','G1','G1 EDU'][j]);
      });
      return invalid || cells.length!==3 || getComputedStyle(r).backgroundColor!==
        (i%2?'rgb(245, 245, 245)':'rgb(255, 255, 255)') ? [i+1] : [];
    }),width<=780);
    const detachedUnits=await table.locator('td').evaluateAll(cells=>cells.filter(c=>{
      const unit=c.textContent.match(/\d (?:mm|kg|N·m|mAh)$/);
      if (!unit) return false;
      const line=offset=>{
        const range=document.createRange();
        range.setStart(c.firstChild,offset);
        range.setEnd(c.firstChild,offset+1);
        return range.getBoundingClientRect().top;
      };
      return Math.abs(line(unit.index)-line(unit.index+2))>1;
    }).map(c=>c.textContent));
    expect(detachedUnits).toEqual([]);
    expect(failures).toEqual([]);
    await expect(page.locator('.g1-spec-note')).toBeVisible();
    const ink = await page.locator('#specifications .g1-kicker, #specifications .g1-spec-overview-entry span, .g1-spec-note, .g1-spec-image-source')
      .evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).color));
    expect(ink).toEqual(Array(5).fill('rgb(51, 51, 51)'));
    // Only mutate this isolated browser fixture. No catalogue values change.
    const sample=await rows.first().evaluate(r=>{
      r.cells[1].textContent='';
      r.cells[2].textContent='G1-EDU-'.repeat(24)+'120 N·m';
      return [getComputedStyle(r.cells[1],'::after').content,r.cells[2].scrollWidth<=r.cells[2].clientWidth+1];
    });
    expect(sample).toEqual(['"要確認"',true]);
  });
}
async function openOptIn(page, width) {
  await page.setViewportSize({width, height: 844});
  await page.route(BASE + '/index.html', async route => {
    const response = await route.fetch();
    let html = await response.text();
    if (!/<body\b/i.test(html)) throw Error('Corporate QA: missing body');
    html = html.replace(/<body([^>]*)>/i, (_, attrs) => {
      const match = /\bclass=(["'])(.*?)\1/i.exec(attrs);
      if (match) return '<body' + attrs.replace(match[0],
        'class=' + match[1] + match[2] + ' aa8-corporate-v1' + match[1]) + '>';
      return '<body' + attrs + ' class="aa8-corporate-v1">';
    });
    await route.fulfill({response,body:html});
  });
  await page.goto(BASE + '/index.html', {waitUntil:'networkidle'});
  await expect(page.locator('body.aa8-corporate-v1')).toHaveCount(1);
  await expect(page.locator("script[data-aa8-menu-runtime='true']")).toHaveCount(0);
}
for (const width of [1440,1024]) {
  test('corporate PC header/footer and brand tokens ' + width, async ({page}) => {
    await openOptIn(page,width);
    await expect(page.locator('header.site-header .nav')).toBeVisible();
    await expect(page.locator('header.site-header .menu')).toBeHidden();
    const s=await page.evaluate(()=>{
      const root=getComputedStyle(document.documentElement);
      const header=getComputedStyle(document.querySelector('.site-header'));
      const footer=getComputedStyle(document.querySelector('.footer'));
      return {blue:root.getPropertyValue('--aa8-corp-primary').trim(),deep:root.getPropertyValue('--aa8-corp-deep').trim(),ink:header.color,footer:footer.backgroundColor};
    });
    expect(s.blue).toBe('#009bd2');
    expect(s.deep).toBe('#0069b5');
    expect(s.ink).toBe('rgb(51, 51, 51)');
    expect(s.footer).toBe('rgb(244, 248, 250)');
    // PC1440 reproduces the mother site's 220px brand / 130x40 contact CTA.
    // At 1024 retain the responsive layout rather than forcing oversized geometry.
    if (width === 1440) {
      const dimensions = await page.evaluate(() => {
        const brand = document.querySelector('.site-header .brand').getBoundingClientRect();
        const cta = document.querySelector('.site-header .nav-cta').getBoundingClientRect();
        return {
          brandWidth: Math.round(brand.width),
          ctaWidth: Math.round(cta.width),
          ctaHeight: Math.round(cta.height),
        };
      });
      expect(dimensions).toEqual({brandWidth: 220, ctaWidth: 130, ctaHeight: 40});
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
  });
}
for (const width of [1023,390,360]) {
  test('corporate SP full-viewport menu and focus contract '+width, async ({page})=>{
    await openOptIn(page,width);
    const toggle=page.locator('.site-header .menu');
    const nav=page.locator('.site-header .nav');
    await expect(toggle).toBeVisible();
    await expect(nav).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded','true');
    await expect(nav).toBeVisible();
    await expect(nav.locator('a').first()).toHaveCSS('color','rgb(255, 255, 255)');
    await expect(page.locator('body')).toHaveClass(/aa8-corporate-menu-open/);
    const navStyle=await nav.evaluate(el=>({
      position:getComputedStyle(el).position,
      background:getComputedStyle(el).backgroundImage,
      width:Math.round(el.getBoundingClientRect().width)
    }));
    expect(navStyle.position).toBe('fixed');
    expect(navStyle.background).toContain('linear-gradient');
    expect(navStyle.width).toBeLessThanOrEqual(width+2);
    const last=nav.locator('a').last();
    await expect(last).toBeVisible();
    await last.focus();
    await page.keyboard.press('Tab');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded','false');
    await expect(toggle).toBeFocused();
    await expect(page.locator('body')).not.toHaveClass(/aa8-corporate-menu-open/);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
  });
}

/* Same existing browser suite. Validate real layout/typography at all
 * original WordPress breakpoints; not just that a footer exists. */
for(const width of [1440,1024,1023,768,767,390,360]){
  test('corporate mother footer actual dimensions '+width,async({page})=>{
    await openOptIn(page,width);
    const footer=page.locator('footer.footer[data-shared-layout="footer"]');
    await expect(footer).toHaveCount(1);
    await expect(footer.locator('.footer-links__column')).toHaveCount(4);
    const v=await footer.evaluate(el=>{
      const get=s=>el.querySelector(s);
      const style=s=>getComputedStyle(get(s));
      const rect=s=>get(s).getBoundingClientRect();
      return {
        surface:getComputedStyle(el).backgroundColor,
        card:style('.footer-shell').backgroundColor,
        cardRadius:Math.round(parseFloat(style('.footer-shell').borderTopLeftRadius)),
        cardWidth:Math.round(rect('.footer-shell').width),
        logoWidth:Math.round(rect('.aa8-main-logo').width),
        navColumns:style('.footer-links').gridTemplateColumns.split(' ').filter(Boolean).length,
        firstTitleColor:style('.footer-links__title').color,
        firstTitleFont:parseFloat(style('.footer-links__title').fontSize),
        titleFont:style('.footer-links__title').fontFamily,
        bottomBorder:style('.footer-bottom').borderTopColor,
        scroll:document.documentElement.scrollWidth-innerWidth,
        titleTexts:[...el.querySelectorAll('.footer-links__title')].map(x=>x.textContent.trim()),
        inlineStyles:el.querySelectorAll('style').length
      };
    });
    expect(v.surface).toBe('rgb(244, 248, 250)');
    expect(v.card).toBe('rgb(255, 255, 255)');
    expect(v.cardRadius).toBe(width<=767?14:18);
    expect(v.cardWidth).toBeLessThanOrEqual(width+1);
    if(width===1440)expect(v.cardWidth).toBe(1280);
    expect(v.logoWidth).toBe(width<=767?205:240);
    expect(v.navColumns).toBe(width<=767?1:width<=1023?2:4);
    expect(v.firstTitleColor).toBe('rgb(0, 105, 181)');
    expect(v.firstTitleFont).toBe(16);
    expect(v.titleFont).toContain('Noto Sans JP');
    expect(v.bottomBorder).toBe('rgba(0, 105, 181, 0.42)');
    expect(v.titleTexts).toEqual(['製品・サービス','導入・事例','研究・サポート','会社情報']);
    expect(v.inlineStyles).toBe(0);
    expect(v.scroll).toBeLessThanOrEqual(2);
  });
}
