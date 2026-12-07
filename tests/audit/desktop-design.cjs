// Read-only desktop website visual audit. No writes, account logins,
// customer actions, order creation, or deployment.
const {chromium}=require('playwright');
const fs=require('node:fs');
const base='https://firmashop.com.ua';
const widths=[1280,1440,1920];
const routes=[['home','/'],['catalog','/catalog'],['product','/product/p3132526876-lcr-tester-pintset']];
fs.mkdirSync('test-results/desktop-audit',{recursive:true});
const report=[];
const rect=(sel)=>{const el=document.querySelector(sel);if(!el)return null;const b=el.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y+scrollY),w:Math.round(b.width),h:Math.round(b.height)};};
async function navigate(page,path){
  for(let n=0;n<3;n++){
    const res=await page.goto(base+path,{waitUntil:'domcontentloaded',timeout:45000});
    if(res?.status()===200){await page.waitForLoadState('networkidle',{timeout:10000}).catch(()=>{});await page.waitForTimeout(700);return res;}
    if(n===2)throw Error(path+' HTTP '+res?.status());
    await page.waitForTimeout(700);
  }
}
async function inspect(page,name,width){
  const runtime=await page.evaluate(()=>{
    const rect=(sel)=>{const el=document.querySelector(sel);if(!el)return null;const b=el.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y+scrollY),w:Math.round(b.width),h:Math.round(b.height)};};
    const images=[...document.images];
    const vp=innerWidth;
    const items=[...document.querySelectorAll('.product-card')];
    const groups=[...document.querySelectorAll('.group-card')];
    const numCols=(arr)=>new Set(arr.slice(0,12).map(x=>Math.round(x.getBoundingClientRect().top))).size;
    const hitTargets=[...document.querySelectorAll('button, a[href]')].filter(el=>{
      const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&b.top>=0&&b.top<800;});
    return {
      viewport:vp,docW:document.documentElement.scrollWidth,docH:document.documentElement.scrollHeight,
      header:rect('.site-header'),main:rect('main'),hero:rect('.hero-banner'),
      heroContent:rect('.hero-banner-body'),heroSearch:rect('.hero-banner .search-form'),
      headerSearch:rect('.site-header .search-form'),promos:rect('.promo-grid'),categoryGrid:rect('.group-grid'),
      productGrid:rect('.product-grid'),firstProduct:rect('.product-card'),
      firstGroup:rect('.group-card'),productGallery:rect('.gallery-main'),
      productBuy:rect('.buy-box'),productPrice:rect('.pdp-price'),
      footer:rect('.site-footer'),groupCount:groups.length,productCount:items.length,
      productRowCount:numCols(items),groupRowCount:numCols(groups),
      missingImages:images.filter(im=>!im.complete || im.naturalWidth===0).slice(0,25).map(im=>({src:im.currentSrc||im.src,alt:im.alt})),
      imagesTotal:images.length,
      tinyTargets:hitTargets.filter(el=>{const b=el.getBoundingClientRect();return b.width<28||b.height<25;}).slice(0,12).map(el=>({text:(el.textContent||el.ariaLabel||'').trim().slice(0,40),w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)}))
    };
  });
  if(runtime.docW>width)throw Error('Horizontal overflow: '+JSON.stringify(runtime));
  const screenshotName=width+'-'+name+'.png';
  await page.screenshot({path:'test-results/desktop-audit/'+screenshotName,animations:'disabled'});
  console.log('DESKTOP_AUDIT '+JSON.stringify({name,width,...runtime}));
  return {name,width,...runtime};
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 const failures=[];
 try{
   for(const width of widths){
    const context=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:1});
    const page=await context.newPage();
    await context.route('**/api/orders',r=>r.abort());
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    for(const [name,path] of routes){
      try{
        await navigate(page,path);
        const snapshot=await inspect(page,name,width);
        snapshot.jsErrors=[...errors];
        errors.length=0;
        report.push(snapshot);
        if(name==='home'){
          const btn=page.locator('.cat-menu-btn');
          if(await btn.isVisible()){
            await btn.click();
            await page.locator('.cat-menu-panel').waitFor({state:'visible',timeout:12000});
            const coords=await page.locator('.cat-menu-panel').evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};});
            if(coords.x<0||coords.x+coords.w>width+1)throw Error('Desktop menu offscreen '+JSON.stringify(coords));
            await page.screenshot({path:'test-results/desktop-audit/'+width+'-menu.png',animations:'disabled'});
            console.log('DESKTOP_MENU '+JSON.stringify({width,...coords,groupItems:await page.locator('.cat-menu-groups li').count(),subTiles:await page.locator('.cat-menu-tile').count()}));
            await page.keyboard.press('Escape');
          }
        }
      }catch(err){
        failures.push({width,name,error:String(err.message)});
        console.log('DESKTOP_AUDIT_FAIL '+JSON.stringify({width,name,error:String(err.message)}));
      }
    }
    await context.close();
   }
 }finally{await browser.close();}
 fs.writeFileSync('test-results/desktop-audit/metrics.json',JSON.stringify({report,failures},null,2));
 console.log('DESKTOP_AUDIT_SUMMARY '+JSON.stringify({passed:report.length,failed:failures.length}));
 if(failures.length) process.exitCode=1;
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
