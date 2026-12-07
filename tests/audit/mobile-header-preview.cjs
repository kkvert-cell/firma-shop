// Read-only preview: inject proposed mobile-header CSS and equivalent markup into
// an isolated browser view of the current public storefront. Never deploys changes.
const { chromium }=require('playwright'),fs=require('node:fs');
const origin='https://firmashop.com.ua';
const stylesheet=fs.readFileSync('src/app/globals.css','utf8');
const marker=stylesheet.lastIndexOf('/* Responsive storefront header');
if(marker<0) throw Error('Missing candidate CSS');
const candidate=stylesheet.slice(marker, stylesheet.indexOf('/* Product purchase-first layout', marker));
fs.mkdirSync('test-results/header',{recursive:true});
const report=[];
async function open(page){
  for(let attempt=0;attempt<3;attempt++){
    const r=await page.goto(origin,{waitUntil:'domcontentloaded',timeout:40000});
    if(r?.status()===200)break;
    if(attempt===2) throw Error('HTTP '+r?.status());
    await page.waitForTimeout(750);
  }
  await page.waitForLoadState('networkidle',{timeout:9000}).catch(()=>{});
  await page.waitForTimeout(500);
}
async function check(browser,w){
  const context=await browser.newContext({viewport:{width:w,height:850}});
  const page=await context.newPage();
  try{
    await open(page);
    await page.addStyleTag({content:candidate});
    await page.evaluate(()=>{
      const account=document.querySelector('.site-header-inner a[href="/account"]');
      if(!account)throw Error('No account link');
      account.classList.add('header-account');
      account.setAttribute('aria-label','Особистий кабінет');
      account.innerHTML='<svg class="header-account-icon" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4.5 20c.6-4.3 3-6 7.5-6s6.9 1.7 7.5 6" stroke="currentColor" fill="none" stroke-width="2"/></svg><span class="header-account-text">Кабінет</span>';
      const cart=document.querySelector('.site-header-inner a[href="/cart"]');
      if(!cart)throw Error('No cart link');
      cart.setAttribute('aria-label','Кошик');
      cart.innerHTML='<svg class="header-cart-icon" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.1 11.5h11.7L21 8H6M9 20h.01M18 20h.01" stroke="currentColor" fill="none" stroke-width="2"/></svg><span class="cart-link-text">Кошик</span>';
      const menu=document.querySelector('.site-header-inner .cat-menu-btn');
      if(!menu)throw Error('No catalog menu');
      menu.setAttribute('aria-label','Каталог');
      if(!menu.querySelector('.cat-menu-btn-label')){
       const label=document.createElement('span');
       label.className='cat-menu-btn-label';label.textContent='Каталог';
       for(const child of [...menu.childNodes]) if(child.nodeType===Node.TEXT_NODE)child.remove();
       menu.appendChild(label);
      }
    });
    await page.waitForTimeout(150);
    const d=await page.evaluate(()=>{
      const find=(s)=>{const el=document.querySelector(s);if(!el)return null;const r=el.getBoundingClientRect();return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)};};
      const shell=find('.site-header'),brand=find('.site-header .brand'),catalog=find('.cat-menu-btn'),account=find('.header-account'),cart=find('.site-header .cart-link'),search=find('.site-header .header-search'),inp=find('.site-header input[name="q"]');
      return {w:innerWidth,docW:document.documentElement.scrollWidth,header:shell,brand,catalog,account,cart,search,input:inp,
        iconsVisible:{
          account:getComputedStyle(document.querySelector('.header-account-icon')).display!=='none',
          cart:getComputedStyle(document.querySelector('.header-cart-icon')).display!=='none'
        }};
    });
    if(w<=899){
      if(d.docW>w)throw Error('Horizontal overflow '+JSON.stringify(d));
      if(d.header.h>=145)throw Error('Header not compact '+JSON.stringify(d));
      if(d.catalog.h<43||d.cart.h<43||d.account.h<43||d.input.w<140)throw Error('Touch target/search width '+JSON.stringify(d));
      if(!d.iconsVisible.account||!d.iconsVisible.cart)throw Error('Action icons missing');
      if(d.search.y<=d.brand.y+34)throw Error('Search row overlaps top row');
      if(!(d.cart.x>=d.account.x+d.account.w-1&&d.account.x>=d.catalog.x+d.catalog.w-1))throw Error('Action buttons overlap '+JSON.stringify(d));
    }else{
      if(d.header.h>=100)throw Error('Desktop header grew '+JSON.stringify(d));
      if(d.input.w<140)throw Error('Desktop search squeezed '+JSON.stringify(d));
      if(d.iconsVisible.account||d.iconsVisible.cart)throw Error('Desktop icons unexpectedly visible');
    }
    await page.screenshot({path:'test-results/header/'+w+'.png',fullPage:false});
    // The production JS component is unmodified in this preview, but menu and search
    // must remain usable with the proposed header geometry.
    await page.locator('.cat-menu-btn').click();
    await page.locator('.cat-menu-panel').waitFor({state:'visible',timeout:8000});
    await page.keyboard.press('Escape');
    await page.locator('.cat-menu-panel').waitFor({state:'detached',timeout:5000});
    const input=page.locator('.site-header input[name="q"]');
    await input.fill('штанген');
    await page.locator('.site-header .suggest-list').waitFor({state:'visible',timeout:12000});
    report.push(d);
    console.log('HEADER '+JSON.stringify(d));
  }finally{await context.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{for(const w of [320,360,390,430,760,768,899,900,1365])await check(browser,w);}
  finally{await browser.close();}
  fs.writeFileSync('test-results/header/report.json',JSON.stringify(report,null,2));
})().catch(e=>{console.error('HEADER_TEST_FAIL',e.stack);process.exitCode=1;});
