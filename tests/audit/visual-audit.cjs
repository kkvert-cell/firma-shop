// Read-only visual audit of public Firmashop storefront. Never submits orders or updates customer data.
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const site=(process.env.SITE_URL||'https://firmashop.com.ua').replace(/\/$/,'');
fs.mkdirSync('test-results/visual',{recursive:true});
const data={site,when:new Date().toISOString(),pages:[],errors:[]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function visit(page,url){
  for(let i=0;i<3;i++){
    const r=await page.goto(new URL(url,site).href,{waitUntil:'domcontentloaded',timeout:40000});
    if(r && r.status()===200){await sleep(1000);return;}
    if(i===2)throw Error('HTTP '+(r?.status()??'?')+' for '+url);
    await sleep(800);
  }
}
async function shot(page,name,emit=true){
  const filename='test-results/visual/'+name+'.jpg';
  const img=await page.screenshot({path:filename,type:'jpeg',quality:50,animations:'disabled',fullPage:false});
  if(emit){
    const b64=img.toString('base64');
    const n=Math.ceil(b64.length/2200);
    for(let i=0;i<n;i++) console.log('VIMG|'+name+'|'+i+'|'+n+'|'+b64.slice(i*2200,(i+1)*2200));
  }
  return filename;
}
async function full(page,name){
  await page.screenshot({path:'test-results/visual/'+name+'-full.jpg',type:'jpeg',quality:62,animations:'disabled',fullPage:true});
}
async function metrics(page,label,width){
  const d=await page.evaluate(()=>{
    const rect=(el)=>{if(!el)return null;const r=el.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),bottom:Math.round(r.bottom)};};
    const txt=(el)=>el?.textContent?.replace(/\s+/g,' ').trim().slice(0,130)||null;
    const sel=(s)=>document.querySelector(s);
    const elements=['.site-header','.site-header-inner','.brand','.header-search','.cat-menu-btn','.cart-link','.hero-banner','.hero-banner-body','.hero-banner h1','.hero-banner .search-bar','.hero-actions','.promo-grid','.group-grid','.group-card','.product-grid','.product-card','.pdp','.pdp .gallery-main','.pdp .buy-box','.site-footer'].map(s=>[s,rect(sel(s))]).filter(x=>x[1]);
    const visible=(el)=>{const b=el.getBoundingClientRect();const cs=getComputedStyle(el);return b.width>0&&b.height>0&&cs.display!=='none'&&cs.visibility!=='hidden';};
    const buttons=[...document.querySelectorAll('button,a,input[type=submit]')].filter(visible).slice(0,65).map(e=>({text:(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,40),w:Math.round(e.getBoundingClientRect().width),h:Math.round(e.getBoundingClientRect().height)}));
    const imgs=[...document.images];
    return {
       title:document.title,h1:txt(sel('h1')),viewport:{w:innerWidth,h:innerHeight},documentW:document.documentElement.scrollWidth,documentH:document.documentElement.scrollHeight,bodyW:document.body.scrollWidth,
       font:getComputedStyle(document.body).fontFamily,bodySize:getComputedStyle(document.body).fontSize,background:getComputedStyle(document.body).backgroundColor,
       blocks:Object.fromEntries(elements),
       images:{total:imgs.length,broken:imgs.filter(x=>x.complete&&x.naturalWidth===0).length,withoutAlt:imgs.filter(x=>!x.hasAttribute('alt')).length},
       productCards:document.querySelectorAll('.product-card').length,
       groupCards:document.querySelectorAll('.group-card').length,
       promoCards:document.querySelectorAll('.promo').length,
       firstViewportProductCards:[...document.querySelectorAll('.product-card')].filter(e=>e.getBoundingClientRect().top<innerHeight).length,
       smallTapTargets:buttons.filter(b=>b.w<40||b.h<40).slice(0,15),
       pageSections:[...document.querySelectorAll('main section')].slice(0,18).map(e=>({class:e.className.toString().slice(0,55),label:txt(e.querySelector('h2,h1,.promo-text strong')),y:Math.round(e.getBoundingClientRect().top)}))
     };
  });
  const record={label,width,...d};
  data.pages.push(record);
  console.log('VMETRIC|'+JSON.stringify(record));
}
async function run(browser,width){
  const context=await browser.newContext({viewport:{width,height:width===390?850:900},deviceScaleFactor:1});
  const page=await context.newPage();
  page.on('pageerror',e=>data.errors.push({width,type:'js',message:e.message}));
  try{
    await visit(page,'/');
    await metrics(page,'home',width);
    await shot(page,(width===390?'mobile':'desktop')+'-home');
    await full(page,(width===390?'mobile':'desktop')+'-home');
    // Grab below the hero for visibility of category card density and promotional content.
    await page.evaluate(()=>scrollTo(0,Math.round(innerHeight*.82)));
    await sleep(2600);
    const homeImgs=await page.evaluate(()=>({groups:[...document.querySelectorAll('.group-card img')].map(x=>({complete:x.complete,width:x.naturalWidth})),collections:[...document.querySelectorAll('.hc-thumb img')].map(x=>({complete:x.complete,width:x.naturalWidth}))}));
    console.log('VIMAGE|'+JSON.stringify({width,stage:'home-scrolled-after-2.6s',...homeImgs}));
    await shot(page,(width===390?'mobile':'desktop')+'-home-scroll');
    await page.evaluate(()=>scrollTo(0,0));
    await page.locator('.cat-menu-btn').click();
    await page.locator('.cat-menu-panel').waitFor({state:'visible',timeout:8000});
    if(width===390){const chev=page.locator('.cat-menu-chev:visible').first();if(await chev.count())await chev.click();}
    else{const links=page.locator('.cat-menu-group');if(await links.count()>1)await links.nth(1).hover();}
    await sleep(350);
    await shot(page,(width===390?'mobile':'desktop')+'-menu');
    await page.keyboard.press('Escape');
    await visit(page,'/catalog');
    await metrics(page,'catalog',width);
    await shot(page,(width===390?'mobile':'desktop')+'-catalog');
    await full(page,(width===390?'mobile':'desktop')+'-catalog');
    const href=await page.locator('a.group-card-main').first().getAttribute('href');
    if(!href)throw Error('No category links for visual audit');
    await visit(page,href);
    await metrics(page,'category',width);
    await shot(page,(width===390?'mobile':'desktop')+'-category');
    await full(page,(width===390?'mobile':'desktop')+'-category');
    const categoryGrid=await page.evaluate(()=>{
      const grid=document.querySelector('.product-grid');
      if(!grid)return null;
      const r=grid.getBoundingClientRect();
      return {left:r.left,right:r.right,width:r.width,scrollWidth:grid.scrollWidth,parentWidth:grid.parentElement?.getBoundingClientRect().width,cssColumns:getComputedStyle(grid).gridTemplateColumns,firstCardWidth:grid.querySelector('.product-card')?.getBoundingClientRect().width};
    });
    console.log('VGRID|'+JSON.stringify({width,...categoryGrid}));
    if(width===390) {
      await page.locator('.product-grid').scrollIntoViewIfNeeded();
      await sleep(1100);
      await shot(page,'mobile-category-products');
    }
    let prod=await page.locator('a.product-card').first().getAttribute('href');
    if(!prod)throw Error('No product links for visual audit');
    await visit(page,prod);
    await metrics(page,'product',width);
    await shot(page,(width===390?'mobile':'desktop')+'-product');
    await full(page,(width===390?'mobile':'desktop')+'-product');
    if(width===390) {
      await page.locator('.pdp-price').scrollIntoViewIfNeeded();
      await sleep(450);
      await shot(page,'mobile-product-price-buy');
    }
    await visit(page,'/cart');
    await metrics(page,'cart',width);
    await shot(page,(width===390?'mobile':'desktop')+'-cart',false);
  }catch(e){data.errors.push({width,type:'audit',message:String(e.stack||e)});console.log('VERROR|'+JSON.stringify({width,message:String(e)}));}
  finally{await context.close();}
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{await run(browser,1365);await run(browser,390);}
 finally{await browser.close();}
 fs.writeFileSync('test-results/visual/metrics.json',JSON.stringify(data,null,2));
 console.log('VSUMMARY|'+JSON.stringify({pages:data.pages.map(x=>x.width+'-'+x.label),errors:data.errors}));
})().catch(e=>{console.error('FATAL',e);process.exitCode=1;});
