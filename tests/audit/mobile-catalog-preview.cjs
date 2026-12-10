// Visual CSS preview only. Injects candidate CSS and matching DOM structure into
// isolated Chromium page of PUBLIC production catalog; never modifies the real site.
// Does not replace testing a deployed React component after approval.
const fs = require('node:fs');
const { chromium } = require('playwright');
const { navigatePublic } = require('./mobile-public-navigation.cjs');
const origin = 'https://firmashop.com.ua';
const category = '/catalog/kontrolno-vymiryuvalnyy-instrument';
const stylesheet = fs.readFileSync('src/app/globals.css', 'utf8');
const pos = stylesheet.lastIndexOf('/* Mobile category refinement.');
if (pos < 0) throw Error('Missing mobile rules');
const candidateCSS = stylesheet.slice(pos, stylesheet.indexOf('/* Responsive storefront header', pos));
fs.mkdirSync('test-results/mobile-catalog', {recursive:true});
const report = [];
async function open(page) {
 await navigatePublic(page,origin+category);
}
async function inspect(browser,width) {
 const context=await browser.newContext({viewport:{width,height:850}});
 const page=await context.newPage();
 try {
  await open(page);
  // Wait for Next.js hydration to finish before manipulating its DOM for this preview.
  await page.waitForLoadState('networkidle',{timeout:10000}).catch(()=>{});
  await page.waitForTimeout(850);
  // PR #18 already ships the responsive subnav. Keep its real React controls:
  // only inject the old experimental DOM for a legacy production page.
  const modern = await page.locator("nav.category-subnav").count() > 0;
  if (!modern) {
    await page.addStyleTag({content:candidateCSS});
    await page.evaluate(()=>{
    const old=document.querySelector('nav.sub-tiles');
    if(!old)throw Error('No subcategory list on live page');
    const nav=document.createElement('nav');
    nav.className='category-subnav';nav.setAttribute('aria-label','Підгрупи');
    const grid=document.createElement('div');grid.className='sub-tiles';
    grid.id='category-subcategory-list';
    while(old.firstChild)grid.appendChild(old.firstChild);
    nav.appendChild(grid);
    const total=grid.querySelectorAll('a.sub-tile').length;
    if(total>6) {
      const btn=document.createElement('button');
      btn.className='category-subnav-toggle';btn.type='button';
      btn.setAttribute('aria-expanded','false');
      btn.setAttribute('aria-controls',grid.id);
      btn.textContent='Показати всі підкатегорії ('+total+') ↓';
      btn.addEventListener('click',()=>{
        const expanded=nav.classList.toggle('is-expanded');
        btn.setAttribute('aria-expanded',String(expanded));
        btn.textContent=expanded?'Згорнути підкатегорії ↑':'Показати всі підкатегорії ('+total+') ↓';
      });
      nav.appendChild(btn);
    }
    old.replaceWith(nav);
   document.querySelector('.catalog-layout')?.classList.add('category-catalog-layout');
    });
  }
  await page.waitForTimeout(400);
  async function metrics() {
    return await page.evaluate(()=>{
      const links=[...document.querySelectorAll('.category-subnav .sub-tile')];
      const grid=document.querySelector('.catalog-layout .product-grid');
      const section=document.querySelector('.catalog-layout > section');
      const button=document.querySelector('.category-subnav-toggle');
      const desktopButton=document.querySelector('.catalog-sub-toggle');
      const r=grid?.getBoundingClientRect();
      return {vp:innerWidth,documentW:document.documentElement.scrollWidth,
        links:links.length,visibleLinks:links.filter(el=>getComputedStyle(el).display!=='none').length,
        buttonVisible:button&&getComputedStyle(button).display!=='none',
        buttonExpanded:button?.getAttribute('aria-expanded'),
        desktopButtonVisible:!!desktopButton&&getComputedStyle(desktopButton).display!=='none',
        desktopButtonExpanded:desktopButton?.getAttribute('aria-expanded'),
        productY: r ? Math.round(r.top+scrollY) : null,
        productGridW:r?Math.round(r.width):null,
        sectionW:section?Math.round(section.getBoundingClientRect().width):null,
        firstTileNameWidth:Math.round(document.querySelector('.sub-tile-name')?.getBoundingClientRect().width||0)};
    });
  }
  const initial=await metrics();
  if(initial.links<20) throw Error('Incomplete subcategory DOM during preview: '+JSON.stringify(initial));
  if(width<=760) {
   if(initial.visibleLinks!==Math.min(initial.links,6))throw Error('Mobile hidden count mismatch '+JSON.stringify(initial));
   if(initial.documentW>width)throw Error('Overflow '+JSON.stringify(initial));
   if(initial.productGridW>initial.sectionW+1)throw Error('Products too wide '+JSON.stringify(initial));
   if(initial.links>6 && !initial.buttonVisible)throw Error('Missing mobile toggle: '+JSON.stringify(initial));
  } else if(modern && width>=1024 && initial.links>8) {
   if(initial.visibleLinks!==8||!initial.desktopButtonVisible||initial.buttonVisible)
     throw Error('Current desktop subnav visibility failed '+JSON.stringify(initial));
  } else {
   if(initial.visibleLinks!==initial.links||initial.buttonVisible)throw Error('Desktop/tablet changed '+JSON.stringify(initial));
  }
  await page.screenshot({path:'test-results/mobile-catalog/'+width+'-first.png'});
  let openState=null, closedState=null;
  if(width<=760 && initial.links>6) {
   await page.locator('.category-subnav-toggle').click();
   openState=await metrics();
   if(openState.visibleLinks!==openState.links||openState.buttonExpanded!=='true')throw Error('Expand failed '+JSON.stringify(openState));
   await page.locator('.category-subnav-toggle').click();
   closedState=await metrics();
   if(closedState.visibleLinks!==6||closedState.buttonExpanded!=='false')throw Error('Collapse failed');
   if(width===390) {
    const product=page.locator('.product-grid');
    await product.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({path:'test-results/mobile-catalog/390-products.png'});
   }
  }
  // The current desktop design deliberately shows eight links initially,
  // expanding the rest using a separate React control at >=1024px.
  let desktopExpanded=null,desktopCollapsed=null;
  if(modern && width>=1024 && initial.links>8) {
    await page.locator('.catalog-sub-toggle').click();
    desktopExpanded=await metrics();
    if(desktopExpanded.visibleLinks!==desktopExpanded.links||desktopExpanded.desktopButtonExpanded!=='true')
      throw Error('Desktop expand failed '+JSON.stringify(desktopExpanded));
    await page.locator('.catalog-sub-toggle').click();
    desktopCollapsed=await metrics();
    if(desktopCollapsed.visibleLinks!==8||desktopCollapsed.desktopButtonExpanded!=='false')
      throw Error('Desktop collapse failed '+JSON.stringify(desktopCollapsed));
  }
  const result={width,modern,initial,open:openState,closed:closedState,desktopExpanded,desktopCollapsed};
  report.push(result);
  console.log('LAYOUT '+JSON.stringify(result));
 } finally {await context.close();}
}
(async()=>{
 const b=await chromium.launch({headless:true});
 try {for(const width of [320,360,390,430,760,768,1365])await inspect(b,width);}
 finally {await b.close();}
 fs.writeFileSync('test-results/mobile-catalog/metrics.json',JSON.stringify(report,null,2));
})().catch(e=>{console.error('PREVIEW_FAILED',e.stack);process.exitCode=1;});
