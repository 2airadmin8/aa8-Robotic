const { createHash } = require('node:crypto');
const { test, expect } = require('@playwright/test');
const base='http://127.0.0.1:4173';
const originals={
  'unitree-g1-d':{file:'assets/img/products/unitree/catalog/unitree-g1-d.png',sha:'fe461d3c3195d5821c42fd5eca3731e0a36fd522bbe4b0b4b5c370dd7a8c2cc1',w:801,h:800},
  'unitree-g1':{file:'assets/img/products/unitree/catalog/28_g1.png',sha:'9d7cc68a7b6e53f337c7bf92ba942bd8d115d56cec63a7f79aaee8fee79ecbd7',w:500,h:500}
};
// TOP R3 uses the approved handling photo and X2 cutout. Keep the
// catalog assertions and the original Master images independent.
const topPhotos={
  'unitree-g1-d':{file:'assets/img/products/unitree/unitree-g1-d/本体搬運.png',sha:'f0cc01a593674177ffbd4297d57608c74e62877664330b5562b626a46d442135',w:1960,h:1270,fit:'cover'},
  'agibot-x2-edu':{file:'assets/x2-edu-body-clean.png',sha:'b7121c55aa0998d1c96c82bff18f71614f463ba9b6876fdf8198d661c8f4fe14',w:941,h:1672}
};
test('G1-D and G1 source images match approved Drive SHA256',async ({request})=>{
 const response=await request.get(base+'/data/products.json');
 expect(response.status()).toBe(200);
 const data=await response.json();
 for (const id of Object.keys(originals)){
   const expected=originals[id]; const item=data.products.find(p=>p.id===id);
   expect(item.image).toBe(expected.file);
   expect(item.imageStatus).toBe('official');
   const image=await request.get(base+'/'+expected.file);
   expect(image.status()).toBe(200);
   expect(createHash('sha256').update(await image.body()).digest('hex')).toBe(expected.sha);
 }
 // Five product photos now come from manufacturer sources, not generic SVG placeholders.
 const provenanceResponse=await request.get(base+'/data/official-media-provenance.json');
 expect(provenanceResponse.status()).toBe(200);
 const provenance=await provenanceResponse.json();
 expect(provenance.products).toHaveLength(5);
 for (const record of provenance.products){
   const product=data.products.find(p=>p.id===record.id);
   expect(product,record.id+' exists').toBeTruthy();
   expect(product.imageStatus).toBe('official');
   expect(product.image).toBe(record.localPath);
   expect(product.imageAssetSourceUrl).toBe(record.sourceAssetUrl);
   const image=await request.get(base+'/'+record.localPath);
   expect(image.status()).toBe(200);
   expect(createHash('sha256').update(await image.body()).digest('hex')).toBe(record.sha256);
 }
});
for (const path of ['/index.html','/products.html']){
 for (const width of [1440,390]){
   test('Approved catalog and TOP images in '+path+' at '+width+'px', async ({page})=>{
     await page.setViewportSize({width,height:900});
     await page.goto(base+path,{waitUntil:'networkidle'});
     const isTop=path==='/index.html';
     if(isTop){
       const ids=await page.locator('[data-product-list] article.product-card').evaluateAll(cards=>cards.map(c=>c.id));
       expect(ids).toEqual(['unitree-g1-d','unitree-go2-edu','agibot-g2','agibot-x2-edu']);
     }
     for(const [id,expected] of Object.entries(isTop?topPhotos:originals)){
       const response=await page.request.get(base+'/'+expected.file);
       expect(response.status()).toBe(200);
       expect(createHash('sha256').update(await response.body()).digest('hex')).toBe(expected.sha);
       const image=page.locator('[data-product-list] #'+id+' .product-visual img');
       await expect(image).toHaveCount(1);
       await expect(image).toHaveAttribute('src',expected.file);
       await image.scrollIntoViewIfNeeded();
       await expect.poll(()=>image.evaluate(i=>i.naturalWidth),{timeout:15000}).toBe(expected.w);
       const details=await image.evaluate(i=>{const r=i.getBoundingClientRect(),s=getComputedStyle(i);
         return {height:r.height,width:r.width,fit:s.objectFit,opacity:s.opacity,naturalHeight:i.naturalHeight};});
       expect(details.naturalHeight).toBe(expected.h);
       expect(details.fit).toBe(expected.fit||'contain');
       expect(details.opacity).toBe('1');
       expect(details.width).toBeGreaterThan(70);
       expect(details.height).toBeGreaterThan(80);
     }
     // Product cards must switch to authoritative Product Master photos.
     const result=await page.request.get(base+'/data/products.json');
     expect(result.status()).toBe(200);
     const products=(await result.json()).products;
     const visibleIds=isTop?['agibot-g2','unitree-go2-edu']:['agibot-g2','agibot-x2-edu','unitree-go2-edu','tianji-marvin'];
     for(const id of visibleIds){
       const p=products.find(x=>x.id===id);
       expect(p.imageStatus).toBe('official');
       const img=page.locator('[data-product-list] #'+id+' .product-visual img');
       await expect(img).toHaveCount(1);
       await expect(img).toHaveAttribute('src',p.image);
       if(isTop) await expect(img).toHaveCSS('opacity','1');
       await img.scrollIntoViewIfNeeded();
       await expect.poll(()=>img.evaluate(x=>x.naturalWidth),{timeout:15000}).toBeGreaterThan(0);
     }
     // Oli is intentionally excluded from the two product grids; its own detail
     // page and official image are checked by separate provenance/visual tests.
     await expect(page.locator('[data-product-list] #limx-oli')).toHaveCount(0);
     expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
   });
 }
}
