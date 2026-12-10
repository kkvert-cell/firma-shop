// Read-only Chromium preview of desktop homepage changes. This injects only
// candidate CSS and equivalent DOM changes into the CURRENT public site.
// It does NOT deploy this PR or test the server-side product fallback SQL.
const {chromium}=require('playwright');
const fs=require('node:fs');
const stylesheet=fs.readFileSync('src/app/globals.css','utf8');
const marker=stylesheet.lastIndexOf('/* ============================================================================\n   Desktop home refresh');
if(marker<0)throw Error('Missing candidate desktop stylesheet');
const proposal=stylesheet.slice(marker);
fs.mkdirSync('test-results/desktop-home',{recursive:true});
const result=[];
async function metrics(page){
 return page.evaluate(()=>{
  function box(q){const el=document.querySelector(q);if(!el)return null;const r=el.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y+scrollY),w:Math.round(r.width),h:Math.round(r.height)};}
  const arr=[...document.querySelectorAll('.home-categories .group-card, main .group-grid .group-card')];
  const xs=arr.map(el=>Math.round(el.getBoundingClientRect().left));
  return {
   width:innerWidth,documentWidth:document.documentElement.scrollWidth,
   header:box('.site-header'),hero:box('.hero-banner'),
   heroSearch:box('.hero-banner .search-bar'),promos:box('.promo-grid'),
   firstCategory:box('.group-grid .group-card'),categoryGrid:box('.group-grid'),
   groupCount:arr.length,uniqueColumns:new Set(xs).size,
   intro:box('.home-desktop-intro'),categoryHeading:box('.home-section-heading'),
   categoryLink:!!document.querySelector('.home-categories a[href="/catalog"]'),
   hiddenCards:arr.filter(el=>{const b=el.getBoundingClientRect();return b.width<10||b.height<10}).length
  };
 });
}
async function run(browser,width){
 const ctx=await browser.newContext({viewport:{width,height:900}});
 const page=await ctx.newPage();
 try{
  const response=await page.goto('https://firmashop.com.ua/',{waitUntil:'domcontentloaded',timeout:40000});
  if(response?.status()!==200)throw Error('Homepage HTTP '+response?.status());
  await page.waitForLoadState('networkidle',{timeout:10000}).catch(()=>{});
  await page.waitForTimeout(400);
  const before=await metrics(page);
  // PR #18 is already live: do not inject the old proposed layout a second time.
  const integrated = await page.locator('.home-desktop-intro > .hero-banner').count()>0 && await page.locator('.home-categories .home-section-heading').count()>0;
  if(width===1440)await page.screenshot({path:'test-results/desktop-home/1440-before.png'});
  if (!integrated) {
  await page.addStyleTag({content:proposal});
  await page.evaluate(()=>{
    const main=document.querySelector('main');
    if(!main)throw Error('No main');
    main.classList.add('home-main');
    const hero=main.querySelector('.hero-banner');
    const promos=main.querySelector('.promo-grid');
    const grid=main.querySelector('.group-grid');
    if(!hero||!promos||!grid)throw Error('Missing home landmarks');
    const intro=document.createElement('div');intro.className='home-desktop-intro';
    hero.before(intro);intro.append(hero,promos);
    const divider=intro.nextElementSibling;
    if(divider?.classList.contains('tick-divider'))divider.classList.add('home-divider');
    const section=grid.parentElement;
    section.classList.add('home-categories');
    const heading=section.querySelector('h2');
    if(!heading)throw Error('Missing category heading');
    heading.removeAttribute('style');heading.id='home-categories-heading';
    const group=document.createElement('div');group.className='home-section-heading';
    const left=document.createElement('div');
    const kicker=document.createElement('p');kicker.className='home-section-kicker';kicker.textContent='Оберіть свій напрям';
    heading.before(group);left.append(kicker,heading);group.append(left);
    const link=document.createElement('a');link.className='home-view-all';link.href='/catalog';link.textContent='Увесь каталог →';
    group.append(link);
  });
  }
  await page.waitForTimeout(300);
  const after=await metrics(page);
  if(after.documentWidth>width)throw Error('Horizontal overflow '+JSON.stringify(after));
  if(after.groupCount!==before.groupCount||after.hiddenCards!==0)throw Error('Group card count/visibility changed '+JSON.stringify(after));
  if(!after.categoryLink)throw Error('Missing full catalog entry link');
  if(width>=1024){
    if(integrated){
      if(after.firstCategory.y>after.hero.y+after.hero.h+175)throw Error('Categories too far below hero '+JSON.stringify(after));
    } else if(after.firstCategory.y>=before.firstCategory.y-75)throw Error('Category cards not meaningfully higher '+JSON.stringify({before,after}));
    if(after.promos.y>after.hero.y+15)throw Error('Service cards not alongside hero');
    if(after.heroSearch.w<250)throw Error('Hero search squeezed');
    if(after.uniqueColumns<Math.min(after.groupCount,4))throw Error('Too few category columns '+JSON.stringify(after));
  }else{
    if(after.promos.y<after.hero.y+after.hero.h-15)throw Error('Mobile vertical layout was changed');
  }
  await page.screenshot({path:'test-results/desktop-home/'+width+'-proposed.png',animations:'disabled'});
  result.push({width,integrated,before,after,categoryRise:before.firstCategory.y-after.firstCategory.y});
  console.log('HOME_DESKTOP '+JSON.stringify({width,baselineCategoryY:before.firstCategory.y,newCategoryY:after.firstCategory.y,categoryRise:before.firstCategory.y-after.firstCategory.y,heroHeight:after.hero.h,columns:after.uniqueColumns,docW:after.documentWidth}));
 }finally{await ctx.close();}
}
(async()=>{
 const b=await chromium.launch({headless:true});
 try{for(const w of [390,768,1024,1100,1280,1440,1920])await run(b,w);}
 finally{await b.close();}
 fs.writeFileSync('test-results/desktop-home/metrics.json',JSON.stringify(result,null,2));
})().catch(e=>{console.error('HOME_DESKTOP_FAILED',e.stack);process.exitCode=1;});
