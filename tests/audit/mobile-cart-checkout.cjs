// Read-only visual preview of proposed cart/checkout CSS in isolated Chromium.
// Uses one catalog product added to browser-local storage. Never submits orders.
const fs=require('node:fs');
const {chromium}=require('playwright');
const {navigatePublic}=require('./mobile-public-navigation.cjs');
const origin='https://firmashop.com.ua';
const css=fs.readFileSync('src/app/globals.css','utf8');
const marker=css.lastIndexOf('/* Cart and checkout mobile polish');
if(marker<0)throw Error('Missing candidate styles');
const newCSS=css.slice(marker);
const results=[];
fs.mkdirSync('test-results/cart-checkout',{recursive:true});
async function visit(page,path){
  await navigatePublic(page,origin+path,{timeoutMs:42000});
  await page.waitForTimeout(600);
}
async function seed(page){
  const product='/product/p3132526876-lcr-tester-pintset';
  await visit(page,product);
  const add=page.locator('.pdp .add-btn');
  if(await add.isEnabled()){
    await add.click();
    await page.locator('.add-note.stock-in').waitFor({state:'visible',timeout:15000});
    return;
  }
  const suggest=await page.request.get(origin+'/api/search/suggest?q='+encodeURIComponent('мультиметр'));
  if(suggest.status()!==200)throw Error('Search suggestions unavailable for test cart');
  const items=(await suggest.json()).products||[];
  for(const p of items.filter(x=>x.isAvailable&&x.price>0).slice(0,6)){
    await visit(page,'/product/'+p.slug);
    if(await page.locator('.add-btn').isEnabled()){
      await page.locator('.add-btn').click();
      await page.locator('.add-note.stock-in').waitFor({state:'visible',timeout:12000});
      return;
    }
  }
  throw Error('No buyable product to seed isolated test cart');
}
async function snap(page,label,width){
  const s=await page.evaluate(()=>{
    const rect=(q)=>{
      const el=document.querySelector(q);if(!el)return null;
      const b=el.getBoundingClientRect();
      return {x:Math.round(b.left),y:Math.round(b.top+scrollY),w:Math.round(b.width),h:Math.round(b.height)};
    };
    const form=document.querySelector('.checkout-form');
    return {
      viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,
      cart:!!document.querySelector('.cart-page'),
      cartLine:rect('.cart-line'),
      cartSummary:rect('.cart-page .cart-summary'),
      qtyMinus:rect('.cart-line .qty button'),
      qtyPlus:rect('.cart-line .qty button:last-child'),
      cartTotal:rect('.cart-line-total'),
      checkoutSummary:rect('.checkout-summary-panel'),
      checkoutTotal:rect('.checkout-summary-panel .cart-sum-row'),
      checkoutForm:rect('.checkout-form'),
      checkoutContact:rect('.checkout-form fieldset:first-child'),
      paymentOption:rect('.checkout-form input[name="payment"]'),
      checkoutSubmit:rect('.checkout-form button[type="submit"]'),
      courierOptions:document.querySelectorAll('.checkout-form input[name="carrier"]').length,
      payments:document.querySelectorAll('.checkout-form input[name="payment"]').length,
      orderLines:document.querySelectorAll('.cart-line').length,
      formPresent:!!form,
      totalText:document.querySelector('.cart-sum-row .price')?.textContent?.trim()??null,
      buttonState:document.querySelector('.checkout-summary-toggle')?.getAttribute('aria-expanded')??null,
      summaryItemsVisible:document.querySelector('.checkout-summary-items')?getComputedStyle(document.querySelector('.checkout-summary-items')).display!=='none':null
    };
  });
  await page.screenshot({path:'test-results/cart-checkout/'+width+'-'+label+'.png',animations:'disabled',fullPage:false});
  console.log('CART_UI '+JSON.stringify({width,label,...s}));
  return s;
}
async function previewCart(page,width){
  await visit(page,'/cart');
  await page.locator('.cart-line').first().waitFor({state:'visible',timeout:16000});
  await page.waitForTimeout(600);
  const before=await snap(page,'cart-before',width);
  // Exercise real cart local state before applying any DOM-only preview.
  const count=page.locator('.cart-line .qty .data').first();
  const old=Number(await count.innerText());
  await page.getByRole('button',{name:'Більше'}).first().click();
  await page.waitForFunction(v=>Number(document.querySelector('.cart-line .qty .data')?.textContent?.trim())===v,old+1);
  await page.getByRole('button',{name:'Менше'}).first().click();
  await page.waitForFunction(v=>Number(document.querySelector('.cart-line .qty .data')?.textContent?.trim())===v,old);
  // PR #18 already contains the responsive cart; do not duplicate its DOM wrappers.
  const cartIntegrated=await page.locator('.cart-page.mobile-cart-layout .cart-line-actions').count()>0;
  if(!cartIntegrated){
  await page.addStyleTag({content:newCSS});
  await page.evaluate(()=>{
    const layout=document.querySelector('.cart-page');layout.classList.add('mobile-cart-layout');
    const lines=layout.querySelectorAll('.cart-line');
    const items=layout.firstElementChild;items.classList.add('cart-items');
    layout.querySelector('.cart-summary').classList.add('cart-main-summary');
    for(const line of lines){
      const qty=line.querySelector('.qty'),total=line.querySelector('.cart-line-total');
      if(!qty||!total)throw Error('Missing cart controls');
      const footer=document.createElement('div');footer.className='cart-line-actions';
      qty.replaceWith(footer);footer.append(qty,total);
    }
  });
  }
  const after=await snap(page,'cart-after',width);
  if(after.documentWidth>width)throw Error('Cart horizontal overflow '+JSON.stringify(after));
  if(width<=900){
    if(after.qtyMinus.w<43||after.qtyPlus.w<43)throw Error('Small quantity target '+JSON.stringify(after));
    if(after.cartSummary.y<after.cartLine.y)throw Error('Cart summary before items');
  }
  return {before,after};
}
async function previewCheckout(page,width){
  await visit(page,'/checkout');
  await page.locator('.checkout-form fieldset').first().waitFor({state:'visible',timeout:15000});
  // Interact with REAL React form, without sending any order.
  await page.locator('.checkout-form input[name="carrier"][value="UKRPOSHTA"]').count().then(async ()=>{
    await page.locator('.checkout-form input[name="carrier"]').last().check();
    await page.getByLabel('Населений пункт').waitFor({state:'visible',timeout:10000});
    await page.locator('.checkout-form input[name="carrier"]').first().check();
  });
  await page.locator('.checkout-form input[name="payment"]').last().count(); // Payment method list is still rendered.
  await page.waitForTimeout(200);
  const before=await snap(page,'checkout-before',width);
  // Live checkout already has its own React summary-toggle and collapse state.
  // Reinjecting the obsolete button would create a duplicate accessible control.
  const checkoutIntegrated=await page.locator('.checkout-layout.mobile-checkout-layout .checkout-summary-toggle').count()>0;
  if(!checkoutIntegrated){
  await page.addStyleTag({content:newCSS});
  await page.evaluate(()=>{
    const layout=document.querySelector('.checkout-layout');
    layout.classList.add('mobile-checkout-layout');
    const aside=layout.querySelector('.cart-summary');aside.classList.add('checkout-summary-panel');
    const list=aside.querySelector('ul.summary-list');
    list.id='checkout-summary-items';list.classList.add('checkout-summary-items');
    const toggle=document.createElement('button');toggle.type='button';
    toggle.className='checkout-summary-toggle';
    toggle.setAttribute('aria-controls','checkout-summary-items');
    toggle.setAttribute('aria-expanded','false');
    const number=[...list.querySelectorAll('li')].length;
    toggle.textContent='Переглянути товари ('+number+') ↓';
    toggle.addEventListener('click',()=>{
      const expanded=list.classList.toggle('is-expanded');
      toggle.setAttribute('aria-expanded',String(expanded));
      toggle.textContent=expanded?'Сховати товари ↑':'Переглянути товари ('+number+') ↓';
    });
    list.before(toggle);
  });
  }
  const after=await snap(page,'checkout-after',width);
  if(after.documentWidth>width)throw Error('Checkout horizontal overflow '+JSON.stringify(after));
  if(after.payments<2||after.courierOptions!==2)throw Error('Payment or shipping choices missing');
  if(before.totalText!==after.totalText)throw Error('Order total changed during preview');
  if(width<=900){
    if(!(after.checkoutSummary.y<after.checkoutForm.y))throw Error('Checkout total not before form');
    if(after.summaryItemsVisible)throw Error('Checkout summary not collapsed');
    const button=page.locator('.checkout-summary-toggle');
    await button.click();
    const expanded=await snap(page,'checkout-expanded',width);
    if(!expanded.summaryItemsVisible||expanded.buttonState!=='true')throw Error('Summary toggle failed');
    await button.click();
    if((await page.locator('.checkout-summary-toggle').getAttribute('aria-expanded'))!=='false')throw Error('Summary cannot close');
  }
  return {before,after};
}
async function run(browser,width){
  const context=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1});
  // Defence in depth: automated audit is forbidden to submit a customer order.
  await context.route('**/api/orders',route=>route.abort());
  const page=await context.newPage();
  try{
    await seed(page);
    const cart=await previewCart(page,width);
    const checkout=await previewCheckout(page,width);
    results.push({width,cart,checkout}); console.log('CART_CHECKOUT_PASS '+width);
  }finally{await context.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{for(const w of [320,360,390,430,760,768,900,901,1365])await run(browser,w);}
  finally{await browser.close();}
  fs.writeFileSync('test-results/cart-checkout/layout-report.json',JSON.stringify(results,null,2));
})().catch(e=>{console.error('CART_CHECKOUT_FAIL',e.stack);process.exitCode=1;});
