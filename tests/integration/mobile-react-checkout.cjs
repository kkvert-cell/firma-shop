// Test the actual combined React cart, checkout and header components locally.
// Fake buyer/cart data live only in browser storage. NO ORDER CAN BE SUBMITTED.
const {chromium}=require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const site=process.env.LOCAL_SITE_URL||'http://127.0.0.1:3000';
const cart=[{id:'fixture-sku-1',slug:'test-product',name:'Тестовий мультиметр для перевірки мобільної корзини',price:1690,image:null,qty:1}];
const details={id:'fixture-sku-1',name:cart[0].name,slug:cart[0].slug,price:1690,oldPrice:null,isAvailable:true,stockQty:10,stockExact:true,image:null};
let illegalOrderCalls=0;
const data=[];
fs.mkdirSync('test-results/react-integration',{recursive:true});
async function setup(browser,width){
 const context=await browser.newContext({viewport:{width,height:850}});
 await context.addInitScript((lines)=>{
  if(!localStorage.getItem('firma-cart-v1'))localStorage.setItem('firma-cart-v1',JSON.stringify(lines));
 },cart);
 await context.route('**/api/orders',route=>{illegalOrderCalls++;return route.abort();});
 await context.route('**/api/cart/check',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items:[details]})}));
 await context.route('**/api/account/prefill',route=>route.fulfill({status:200,contentType:'application/json',body:'{}'}));
 await context.route('**/api/payment/methods',route=>route.fulfill({status:200,contentType:'application/json',body:'{"online":false}'}));
 await context.route('**/api/np/**',route=>route.fulfill({status:200,contentType:'application/json',body:'{"items":[]}'}));
 return context;
}
async function layout(page){
 return page.evaluate(()=>{
  const get=(selector)=>{
   const el=document.querySelector(selector);
   if(!el)return null;
   const r=el.getBoundingClientRect();
   return {x:Math.round(r.x),y:Math.round(r.y+scrollY),w:Math.round(r.width),h:Math.round(r.height)};
  };
  return {
   viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,
   header:get('.site-header'),cart:get('.cart-line'),
   cartSummary:get('.mobile-cart-layout .cart-main-summary'),
   checkoutSummary:get('.checkout-summary-panel'),checkoutForm:get('.checkout-form'),
   firstCartQty:get('.cart-line .qty button'),secondCartQty:get('.cart-line .qty button:last-child'),
   summaryExpanded:document.querySelector('.checkout-summary-toggle')?.getAttribute('aria-expanded'),
   summaryListDisplay:document.querySelector('.checkout-summary-items')?getComputedStyle(document.querySelector('.checkout-summary-items')).display:null,
   accountIcon:document.querySelector('.header-account-icon')?getComputedStyle(document.querySelector('.header-account-icon')).display:null,
   cartIcon:document.querySelector('.header-cart-icon')?getComputedStyle(document.querySelector('.header-cart-icon')).display:null,
   search:get('.header-search'),
   cartItemCount:document.querySelectorAll('.cart-line').length
  };
 });
}
async function check(browser,width){
 const ctx=await setup(browser,width);
 const page=await ctx.newPage();
 const clientErrors=[];
 page.on('pageerror',e=>clientErrors.push(e.message));
 try{
   let r=await page.goto(site+'/cart',{waitUntil:'domcontentloaded',timeout:45000});
   assert(r&&r.status()===200,'Local cart HTTP '+r?.status());
   await page.locator('.cart-line').waitFor({state:'visible',timeout:30000});
   let row=await layout(page);
   assert.equal(row.cartItemCount,1);
   assert(row.documentWidth<=width,'Cart overflow '+JSON.stringify(row));
   if(width<=900){
     assert(row.firstCartQty.w>=43&&row.secondCartQty.w>=43,'Quantity buttons too small');
     if(width<=899) {
       assert(row.header.h<140,'Header too tall in combined React');
       assert.equal(row.accountIcon,'block','Account icon not visible');
       assert.equal(row.cartIcon,'block','Cart icon not visible');
     }
   }else{
     assert(row.header.h<100,'Desktop header changed');
   }
   const qty=page.locator('.cart-line .qty .data');
   await page.getByRole('button',{name:'Більше'}).click();
   await page.waitForFunction(()=>document.querySelector('.cart-line .qty .data')?.textContent?.trim()==='2');
   await page.getByRole('button',{name:'Менше'}).click();
   await page.waitForFunction(()=>document.querySelector('.cart-line .qty .data')?.textContent?.trim()==='1');
   if(width===390)await page.screenshot({path:'test-results/react-integration/390-cart.png'});
   await page.getByRole('link',{name:'Оформити замовлення'}).click();
   await page.waitForURL('**/checkout',{timeout:20000});
   await page.locator('.checkout-form').waitFor({state:'visible',timeout:20000});
   let form=await layout(page);
   assert(form.documentWidth<=width,'Checkout overflow '+JSON.stringify(form));
   assert.equal(await page.locator('.checkout-form input[name="carrier"]').count(),2);
   assert.equal(await page.locator('.checkout-form input[name="payment"]').count(),2);
   const toggle=page.locator('.checkout-summary-toggle');
   if(width<=900){
     assert(form.checkoutSummary.y<form.checkoutForm.y,'Summary must appear before form');
     assert.equal(form.summaryExpanded,'false');
     assert.equal(form.summaryListDisplay,'none');
     await toggle.click();
     assert.equal(await toggle.getAttribute('aria-expanded'),'true');
     assert(await page.locator('.checkout-summary-items').isVisible());
     await toggle.click();
     assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   }else{
     assert(form.checkoutSummary.x>form.checkoutForm.x,'Desktop summary should remain right of form');
     assert.equal(form.summaryListDisplay,'grid');
   }
   await page.locator('input[autocomplete="given-name"]').fill('Тест');
   await page.locator('input[autocomplete="family-name"]').fill('Покупець');
   await page.locator('input[autocomplete="tel"]').fill('0990000000');
   await page.locator('.checkout-form input[name="carrier"]').last().check();
   await page.getByLabel('Населений пункт').fill('Мукачево');
   await page.getByLabel('Відділення або адреса').fill('Відділення 1');
   await page.locator('.checkout-form input[name="payment"]').last().check();
   assert(await page.locator('.checkout-form input[name="payment"]').last().isChecked());
   assert.equal(illegalOrderCalls,0,'Attempt to submit a test order was made');
   if(width===390)await page.screenshot({path:'test-results/react-integration/390-checkout.png'});
   assert.deepEqual(clientErrors,[],'React client exceptions '+JSON.stringify(clientErrors));
   const entry={width,cart:row,checkout:form,clientErrors:clientErrors.length};
   data.push(entry);console.log('REACT_PASS '+JSON.stringify({width,headerHeight:row.header.h,cartDocumentWidth:row.documentWidth,checkoutDocumentWidth:form.documentWidth,qtyButton:row.firstCartQty.w,payments:2,carriers:2}));
 }finally{await ctx.close();}
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const width of [320,390,768,901,1365])await check(browser,width);}
 finally{await browser.close();}
 assert.equal(illegalOrderCalls,0);
 fs.writeFileSync('test-results/react-integration/layout.json',JSON.stringify(data,null,2));
})().catch(e=>{console.error('REACT_INTEGRATION_FAIL',e.stack);process.exitCode=1;});
