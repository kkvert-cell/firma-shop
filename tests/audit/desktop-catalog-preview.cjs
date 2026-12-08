// Read-only isolated CSS/DOM preview of the proposed desktop catalog UI on
// the CURRENT public website. No orders, DB changes, test site, or deployment.
const {chromium}=require('playwright');
const fs=require('node:fs');
const css=fs.readFileSync('src/app/globals.css','utf8');
const marker=css.lastIndexOf('/* ============================================================================\n   Desktop catalog refresh');
if(marker<0)throw Error('Candidate CSS marker missing');
const styles=css.slice(marker);
const origin='https://firmashop.com.ua';
const widths=[390,768,1024,1280,1440,1920];
const output='test-results/desktop-catalog';
fs.mkdirSync(output,{recursive:true});
const report=[];
async function open(page,route){
 for(let attempt=0;attempt<3;attempt++){
  const r=await page.goto(origin+route,{waitUntil:'domcontentloaded',timeout:40000});
  if(r?.status()===200){await page.waitForLoadState('networkidle',{timeout:9000}).catch(()=>{});await page.waitForTimeout(350);return;}
  if(attempt===2)throw Error(route+' HTTP '+r?.status());
  await page.waitForTimeout(850);
 }
}
async function determineRoute(browser){
 const p=await browser.newPage({viewport:{width:1365,height:900}});
 try{
  await open(p,'/catalog');
  const routes=await p.locator('.group-card-main').evaluateAll(nodes=>nodes.slice(0,5).map(n=>new URL(n.href).pathname));
  if(!routes.length)throw Error('Catalog index contains no category links');
  let best={route:routes[0],subCount:-1,productCount:-1};
  for(const route of routes){
   try{
    await open(p,route);
    const subCount=await p.locator('.sub-tiles .sub-tile').count();
    const productCount=await p.locator('.product-card').count();
    if(productCount>0&&subCount>=best.subCount)best={route,subCount,productCount};
   }catch(err){console.warn('ROUTE_SKIPPED '+route+' '+String(err.message));}
  }
  console.log('CATALOG_ROUTE '+JSON.stringify(best));
  return best.route;
 }finally{await p.close();}
}
async function capture(browser,route,width){
 const ctx=await browser.newContext({viewport:{width,height:900}});
 const page=await ctx.newPage();
 try{
  await open(page,route);
  const before=await read(page);
  if(width===1440)await page.screenshot({path:output+'/1440-before.png'});
  await page.addStyleTag({content:styles});
  await page.evaluate(()=>{
   const main=document.querySelector('main');
   const layout=main?.querySelector('.catalog-layout');
   if(!main||!layout)throw Error('Missing category layout');
   main.classList.add('catalog-category-page');
   const title=main.querySelector('.page-title');
   if(!title)throw Error('Missing page title');
   const heading=document.createElement('header');heading.className='catalog-category-heading';
   const kicker=document.createElement('p');kicker.className='catalog-category-eyebrow';kicker.textContent='Каталог товарів';
   title.before(heading);heading.append(kicker,title);
   const info=heading.nextElementSibling;
   if(info?.classList.contains('muted')){info.classList.add('catalog-category-summary');heading.append(info);}
   const nav=main.querySelector('.sub-tiles');
   if(nav){
    const block=document.createElement('section');block.className='catalog-subnav';
    const header=document.createElement('div');header.className='catalog-subnav-heading';
    const title=document.createElement('h2');title.textContent='Підкатегорії';
    const subtitle=document.createElement('span');subtitle.textContent=nav.querySelectorAll('.sub-tile').length+' напрямів';
    header.append(title,subtitle);nav.before(block);block.append(header,nav);nav.classList.add('catalog-sub-tiles');
    [...nav.querySelectorAll('.sub-tile')].forEach((a,i)=>{if(i>=8)a.classList.add('catalog-sub-extra')});
    if(nav.querySelectorAll('.sub-tile').length>8){
      const btn=document.createElement('button');btn.type='button';btn.className='catalog-sub-toggle';btn.setAttribute('aria-expanded','false');btn.textContent='Показати всі підкатегорії';
      btn.addEventListener('click',()=>{
       const open=nav.classList.toggle('is-expanded');btn.setAttribute('aria-expanded',String(open));btn.textContent=open?'Згорнути підкатегорії':'Показати всі підкатегорії';
      });
      block.append(btn);
    }
   }
   const aside=layout.querySelector('aside');
   if(aside){
    aside.classList.add('catalog-sidebar');
    const form=aside.querySelector('.filters-form');
    if(form){
     const hd=document.createElement('div');hd.className='catalog-filter-heading';
     hd.innerHTML='<h2>Фільтри</h2>';form.prepend(hd);
    }
   }
   const results=layout.querySelector('section');
   if(results){
    results.classList.add('catalog-results');
    const tb=results.querySelector('.toolbar');
    if(tb){
      tb.classList.add('catalog-toolbar');
      const hd=document.createElement('div');hd.className='catalog-results-title';
      const title=document.createElement('h2');title.textContent='Товари';
      const count=document.createElement('span');count.className='muted';count.textContent='Товари у категорії';
      hd.append(title,count);tb.prepend(hd);
    }
    const grid=results.querySelector('.product-grid');
    if(grid){
     grid.classList.add('catalog-product-grid');
     grid.querySelectorAll('.product-card').forEach(card=>{
      const cta=document.createElement('span');cta.className='catalog-product-cta';cta.setAttribute('aria-hidden','true');cta.textContent='Переглянути товар →';card.append(cta);
     });
    }
   }
  });
  await page.waitForTimeout(250);
  const after=await read(page);
  // Existing production mobile catalog has ~10px horizontal overflow (PR #9
  // addresses it). Desktop design must not make that pre-existing issue worse.
  if(after.docW>Math.max(width,before.docW))throw Error('New horizontal overflow '+JSON.stringify({before,after}));
  if(before.products!==after.products)throw Error('Product cards count changed');
  if(before.subcategories!==after.subcategories)throw Error('Category links count changed');
  if(width>=1024){
   if(after.sidebar?.w<200)throw Error('Sidebar too narrow');
   if(after.results?.w<440)throw Error('Products squeezed');
   if(after.ctaVisible!==before.products)throw Error('Missing product CTA '+JSON.stringify(after));
   if(after.sortLinks<2)throw Error('Sorting options missing');
   if(after.products>0&&after.productColumns<2)throw Error('Only one product column');
   if(after.subcategories>8&&after.visibleSubcategories!==8)throw Error('Desktop subcategory collapse broken');
  }else{
   if(after.ctaVisible!==0)throw Error('Desktop-only CTA leaked to mobile');
   if(after.visibleSubcategories!==after.subcategories)throw Error('Mobile subcategories incorrectly hidden');
  }
  await page.screenshot({path:output+'/'+width+'-proposed.png',animations:'disabled'});
  if(width>=1024 && after.subcategories>8){
   const toggle=page.locator('.catalog-sub-toggle');
   await toggle.click();
   const expanded=await read(page);
   if(expanded.visibleSubcategories!==expanded.subcategories)throw Error('Expand did not reveal all subcategories');
   await toggle.click();
   const closed=await read(page);
   if(closed.visibleSubcategories!==8)throw Error('Collapse failed');
  }
  console.log('CATALOG_DESKTOP '+JSON.stringify({width,route,before,after}));
  report.push({width,route,before,after});
 }finally{await ctx.close();}
}
async function read(page){
 return page.evaluate(()=>{
  const rect=q=>{let e=document.querySelector(q);if(!e)return null;const r=e.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y+scrollY),w:Math.round(r.width),h:Math.round(r.height)};};
  const list=[...document.querySelectorAll('.sub-tiles .sub-tile')];
  const prods=[...document.querySelectorAll('.product-card')];
  const visible=el=>{const x=el.getBoundingClientRect();return x.width>0&&x.height>0&&getComputedStyle(el).display!=='none'};
  return {docW:document.documentElement.scrollWidth,title:rect('.page-title'),sidebar:rect('.catalog-sidebar, .catalog-layout aside'),results:rect('.catalog-results, .catalog-layout > section'),grid:rect('.product-grid'),firstProduct:rect('.product-card'),subcategories:list.length,visibleSubcategories:list.filter(visible).length,products:prods.length,productColumns:new Set(prods.slice(0,9).map(el=>Math.round(el.getBoundingClientRect().left))).size,ctaVisible:[...document.querySelectorAll('.catalog-product-cta')].filter(visible).length,sortLinks:document.querySelectorAll('.sort-links a').length};
 });
}
async function indexPreview(browser){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 try{
  await open(page,'/catalog');
  await page.addStyleTag({content:styles});
  await page.evaluate(()=>{
   const main=document.querySelector('main');main?.classList.add('catalog-index-page');
   const h=main?.querySelector('.page-title');if(!h)throw Error('Index title not found');
   const banner=document.createElement('header');banner.className='catalog-index-heading';h.before(banner);
   const kicker=document.createElement('p');kicker.className='catalog-category-eyebrow';kicker.textContent='Оберіть потрібний напрям';
   banner.append(kicker,h);
  });
  const d=await page.evaluate(()=>({docW:document.documentElement.scrollWidth,groups:document.querySelectorAll('.group-card').length,cols:new Set([...document.querySelectorAll('.group-card')].map(e=>Math.round(e.getBoundingClientRect().left))).size}));
  if(d.docW>1440||d.groups===0)throw Error('Index layout invalid '+JSON.stringify(d));
  await page.screenshot({path:output+'/1440-index-proposed.png'});
  console.log('CATALOG_INDEX '+JSON.stringify(d));
 }finally{await page.close();}
}
(async()=>{
 const b=await chromium.launch({headless:true});
 try{
  const route=await determineRoute(b);
  for(const w of widths)await capture(b,route,w);
  await indexPreview(b);
 }finally{await b.close();}
 fs.writeFileSync(output+'/metrics.json',JSON.stringify(report,null,2));
})().catch(err=>{console.error('CATALOG_DESKTOP_FAILED',err.stack||err);process.exitCode=1;});
