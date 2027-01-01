const {test,expect}=require('@playwright/test');
const base=process.env.AA8_TEST_BASE||'http://127.0.0.1:4173';
for(const width of [1440,390]){
  test('products catalog, hero and G1 image baseline at '+width+'px',async({page})=>{
    await page.setViewportSize({width,height:900});
    await page.goto(base+'/products.html',{waitUntil:'networkidle'});
    const hero=page.locator('.product-page-hero h1');
    await expect(hero).toBeVisible();
    const title=await hero.evaluate(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();
      return{font:parseFloat(s.fontSize),lineHeight:parseFloat(s.lineHeight),height:r.height,width:r.width,scrollWidth:e.scrollWidth}});
    expect(title.font).toBeLessThanOrEqual(width===1440?49:35);
    expect(title.font).toBeGreaterThanOrEqual(width===1440?38:28);
    expect(title.scrollWidth).toBeLessThanOrEqual(title.width+1);
    const root=page.locator('[data-product-list]');
    await expect(root).toHaveAttribute('data-exclude-products','limx-oli');
    await expect(root.locator('.research-product-card')).toHaveCount(12);
    await expect(root.locator('#unitree-g1-plus')).toHaveCount(1);
    await expect(root.locator('#unitree-h2-d')).toHaveCount(1);
    await expect(root.locator('#limx-oli')).toHaveCount(0);
    await expect(page.locator('.product-list-summary')).toContainText('12製品を比較');
    for(const [id,filename] of [['unitree-g1-d','unitree-g1-d.png'],['unitree-g1','28_g1.png']]){
      const im=root.locator('#'+id+' .product-visual img');
      await expect(im).toHaveAttribute('src',new RegExp(filename.replaceAll('.','\\.')+'$'));
      await im.scrollIntoViewIfNeeded();
      await expect.poll(()=>im.evaluate(i=>i.naturalWidth)).toBe(id==='unitree-g1-d'?801:500);
      const c=await im.evaluate(i=>{const s=getComputedStyle(i);return{fit:s.objectFit,position:s.objectPosition,padBottom:parseFloat(s.paddingBottom)};});
      expect(c.fit).toBe('contain');
      expect(c.position).toBe('50% 100%');
      expect(c.padBottom).toBe(0);
    }
    await expect(root.locator('#agibot-g2')).toHaveCount(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  });
  test('CEO requested G1 specification photo half-scale only on desktop '+width+'px',async({page})=>{
    await page.setViewportSize({width,height:900});
    await page.goto(base+'/products/unitree-g1.html',{waitUntil:'networkidle'});
    const image=page.locator('.g1-spec-overview-figure img');
    await image.scrollIntoViewIfNeeded();
    await expect.poll(()=>image.evaluate(i=>i.naturalWidth)).toBe(630);
    const measure=await image.evaluate(i=>{const r=i.getBoundingClientRect();return{w:r.width,h:r.height};});
    const w=width===1440?315:346, h=width===1440?295:346*590/630;
    expect(Math.abs(measure.w-w)).toBeLessThanOrEqual(1);
    expect(Math.abs(measure.h-h)).toBeLessThanOrEqual(1);
    await expect(page.locator('.g1-spec-table tbody tr:not(.g1-spec-group)')).toHaveCount(28);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  });
}

// W11/W13: test the customer flow, not the implementation of the controls.
for(const width of [1440,390,360]){
  const pair='unitree-g1-d,agibot-g2';
  const start=async(page,query)=>{
    await page.setViewportSize({width,height:820});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto(base+'/products.html?'+query);
    await expect(page.locator('[data-compare-checkbox]')).toHaveCount(12);
  };
  const chosen=page=>new URL(page.url()).searchParams.get('compare');
  const pick=async(page,id)=>{
    const target=page.locator('#'+id+' [data-compare-checkbox]');
    await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await target.click();
  };
  test('W11 empty catalog has a full reset and manual inquiry '+width,async({page})=>{
    await start(page,'maker=agibot&filter=quadruped&compare='+pair);
    await expect(page.locator('.research-product-card:visible')).toHaveCount(0);
    const empty=page.locator('.catalog-no-results');
    await expect(empty).toBeVisible();
    await expect(empty.getByRole('link')).toHaveAttribute('href',/^contact\.html\?service=multi-brand-comparison$/);
    await empty.getByRole('button').click();
    await expect(page.locator('.research-product-card:visible')).toHaveCount(12);
    for(const name of ['maker','filter'])expect(new URL(page.url()).searchParams.has(name)).toBeFalsy();
    expect(chosen(page)).toBe(pair);
    await expect(empty).toBeHidden();
  });
  test('W13 pair and W11 fourth choice follow the current selection '+width,async({page})=>{
    await start(page,'compare='+pair);
    const panel=page.locator('#research-pair');
    await expect(panel).toBeVisible();
    await page.locator('[data-compare-clear]').click();
    await expect(panel).toBeHidden();
    expect(chosen(page)).toBeNull();
    await pick(page,'agibot-g2');await pick(page,'unitree-g1-d');
    await expect(panel).toBeVisible();
    await pick(page,'unitree-g1');
    await expect(panel).toBeHidden();
    const previous=chosen(page);
    const box=page.locator('dialog.catalog-replace');
    for(const mode of ['escape','cancel','confirm']){
      await pick(page,'unitree-h2');
      await expect(box).toBeVisible();
      expect(chosen(page)).toBe(previous);
      if(mode==='confirm')await box.locator('[data-replace-id="agibot-g2"]').click();
      else if(mode==='cancel')await box.getByRole('button',{name:'キャンセル'}).click();
      else await page.keyboard.press('Escape');
      await expect(box).toHaveCount(0);
      if(mode!=='confirm')expect(chosen(page)).toBe(previous);
    }
    expect(chosen(page)).toBe('unitree-h2,unitree-g1-d,unitree-g1');
    await expect(page.locator('[data-compare-checkbox]:checked')).toHaveCount(3);
    await expect(page.locator('#agibot-g2 [data-compare-checkbox]')).not.toBeChecked();
    await expect(panel).toBeHidden();
    await page.locator('[data-compare-open]').click();
    await expect(page.locator('[data-compare-dialog]')).toBeVisible();
    const link=await page.locator('[data-compare-consult]').getAttribute('href');
    const products=new URL(link,base).searchParams.get('product');
    expect(products).toContain('H2');expect(products).toContain('G1-D');expect(products).not.toContain('G2');
  });
  test('W11 catalog keyboard focus above compare bar '+width,async({page})=>{
    await start(page,'compare='+pair);
    await expect(page.locator('[data-compare-bar]')).toBeVisible();
    const first=page.locator('#unitree-g1-d [data-compare-checkbox]');
    // Start at the last visible checkbox above the sticky comparison bar.
    await first.evaluate(el=>{
      const bar=document.querySelector('[data-compare-bar]').getBoundingClientRect();
      const start=el.closest('label').getBoundingClientRect();
      window.scrollBy({top:start.bottom-bar.top+4,behavior:'instant'});
    });
    await first.focus();
    const blocked=[];
    for(let i=0;i<9;i++){
      await page.keyboard.press('Tab');
      const state=await page.evaluate(async()=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const target=document.activeElement,rect=target.getBoundingClientRect();
        const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
        return {id:target.closest('.research-product-card')?.id,kind:target.tagName,
          hidden:!!hit?.closest('[data-compare-bar]')&&!target.closest('[data-compare-bar]')};
      });
      expect(state.id).toBeTruthy();
      if(state.hidden)blocked.push(state.id+'/'+state.kind);
    }
    expect(blocked,'W11_COMPARE_BAR_OBSCURES_FOCUS').toEqual([]);
  });
}
