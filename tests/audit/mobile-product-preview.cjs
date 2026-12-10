// Read-only visual preview. Inject candidate CSS + matching markup into an
// isolated browser view of a public product page. Never deploy or order.
const fs=require('node:fs'),{chromium}=require('playwright');
const {navigatePublic}=require('./mobile-public-navigation.cjs');
const site='https://firmashop.com.ua';
const pagePath='/product/p3132526876-lcr-tester-pintset';
const stylesheet=fs.readFileSync('src/app/globals.css','utf8');
const marker=stylesheet.lastIndexOf('/* Product purchase-first layout');
if(marker<0)throw Error('Missing candidate CSS');
const newCSS=stylesheet.slice(marker, stylesheet.indexOf('/* Cart and checkout mobile polish', marker));
fs.mkdirSync('test-results/product-mobile',{recursive:true});
const records=[];
async function visit(page){
 await navigatePublic(page,site+pagePath);
 await page.waitForLoadState('networkidle',{timeout:9000}).catch(()=>{});
 await page.waitForTimeout(500);
}
async function measurements(page){
 return page.evaluate(()=>{
  const find=(sel)=>{const el=document.querySelector(sel);if(!el)return null;const b=el.getBoundingClientRect();return {x:Math.round(b.left),y:Math.round(b.top+scrollY),w:Math.round(b.width),h:Math.round(b.height)}};
  const thumbs=document.querySelector('.gallery-thumbs');
  const gallery=document.querySelector('.gallery-main');
  return {w:innerWidth,docW:document.documentElement.scrollWidth,
    title:find('.pdp .page-title'),price:find('.pdp-price-main'),buy:find('.pdp .add-btn'),
    gallery:find('.gallery-main'),benefits:find('.pdp-benefits'),header:find('.site-header'),
    breadcrumb:find('.pdp-breadcrumbs'),buttons:document.querySelectorAll('.pdp .add-btn').length,
    thumbs:thumbs?.querySelectorAll('button').length??0,thumbRows:thumbs?.getBoundingClientRect().height??0,
    thumbScrollW:thumbs?.scrollWidth??0,thumbW:thumbs?.clientWidth??0,
    galleryImageW:gallery?.querySelector('img')?.naturalWidth??0};
 });
}
async function run(browser,width){
 const context=await browser.newContext({viewport:{width,height:850}});
 const page=await context.newPage();
 try{
  await visit(page);
  const before=await measurements(page);
  // The once-experimental product markup is now the production PR #18 layout.
  // Applying the old DOM transformation again breaks valid breadcrumbs.
  const integrated=await page.locator('.pdp-breadcrumbs-full').count()>0 && await page.locator('.pdp.pdp-compact-mobile').count()>0;
  if(!integrated){
  await page.addStyleTag({content:newCSS});
  await page.evaluate(()=>{
   const oldCrumb=document.querySelector('main > .breadcrumbs');
   if(!oldCrumb)throw Error('No full breadcrumbs');
   const parent=document.createElement('div');parent.className='pdp-breadcrumbs';
   const full=document.createElement('div');full.className='pdp-breadcrumbs-full';
   oldCrumb.replaceWith(parent);full.appendChild(oldCrumb);
   const short=document.createElement('nav');short.className='pdp-breadcrumbs-short breadcrumbs';
   short.setAttribute('aria-label','Коротка навігація');
   short.innerHTML='<a href="/">Головна</a><span class="sep" aria-hidden="true">/</span><a href="/catalog/kontrolno-vymiryuvalnyy-instrument" class="pdp-breadcrumbs-parent">Контрольно-вимірювальний інструмент</a>';
   parent.appendChild(full);parent.appendChild(short);
   const pdp=document.querySelector('.pdp');if(!pdp)throw Error('No product detail');
   pdp.classList.add('pdp-compact-mobile');
   const gallery=pdp.querySelector('.gallery');if(!gallery)throw Error('No gallery');
   const gw=document.createElement('div');gw.className='pdp-gallery-column';
   gallery.replaceWith(gw);gw.appendChild(gallery);
   const info=pdp.lastElementChild;info.classList.add('pdp-info');
   const box=info.querySelector('.buy-box');if(!box)throw Error('No buy box');
   box.classList.add('pdp-buy-box');
   const summary=document.createElement('div');summary.className='pdp-summary';
   while(info.firstChild&&info.firstChild!==box)summary.appendChild(info.firstChild);
   info.insertBefore(summary,box);
   const controls=document.createElement('div');controls.className='pdp-buy-controls';
   const benefit=box.querySelector('.benefits');
   while(box.firstChild&&box.firstChild!==benefit)controls.appendChild(box.firstChild);
   box.insertBefore(controls,benefit);
   benefit.classList.add('pdp-benefits');
  });
  }
  await page.waitForTimeout(350);
  const after=await measurements(page);
  if(after.buttons!==1)throw Error('Duplicated purchase button');
  if(after.thumbs!==before.thumbs)throw Error('Gallery thumbnails missing');
  if(after.docW>width)throw Error('Horizontal overflow '+JSON.stringify(after));
  if(width<=760){
   if(!integrated && !(after.buy.y < before.buy.y-150))throw Error('Button not moved upward enough '+JSON.stringify({before,after}));
   if(!(after.buy.y<after.gallery.y))throw Error('Buy button not above gallery');
   if(!(after.price.y<after.buy.y))throw Error('Price no longer before CTA');
   if(!(after.benefits.y>after.gallery.y))throw Error('Benefits must remain below image');
   if(after.buy.w<220)throw Error('Button too narrow '+JSON.stringify(after));
   if(after.gallery.w<after.title.w-1)throw Error('Gallery does not fill column '+JSON.stringify(after));
   if(after.thumbs>5&&after.thumbRows>100)throw Error('Thumbnails wrap on mobile');
  }else{
   if(!(after.gallery.x<after.title.x))throw Error('Desktop gallery/details positions changed');
   if(!(after.buy.y>after.price.y))throw Error('Desktop purchase order changed');
  }
  await page.screenshot({path:'test-results/product-mobile/'+width+'-product.png'});
  const record={width,integrated,before,after,improvement:before.buy.y-after.buy.y};
  records.push(record);console.log('PDP_LAYOUT '+JSON.stringify(record));
 }finally{await context.close();}
}
(async()=>{
 const b=await chromium.launch({headless:true});
 try{for(const w of [320,360,390,430,760,768,1365])await run(b,w);}
 finally{await b.close();}
 fs.writeFileSync('test-results/product-mobile/metrics.json',JSON.stringify(records,null,2));
})().catch(e=>{console.error('PDP_PREVIEW_FAILED',e.stack);process.exitCode=1;});
