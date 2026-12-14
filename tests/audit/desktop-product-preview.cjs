// Read-only browser preview. Candidate CSS + structural DOM only is injected
// into the EXISTING public page. This does not deploy PR code or connect to
// staging/database. All navigation is GET, no cart or order interactions.
const {chromium}=require("playwright");
const fs=require("node:fs");
const css=fs.readFileSync("src/app/globals.css","utf8");
const marker=css.lastIndexOf("/* ============================================================================\n   Product detail redesign");
if(marker<0)throw Error("Missing candidate CSS marker");
const styles=css.slice(marker);
const base="https://firmashop.com.ua";
const widths=[390,768,1024,1280,1440,1920];
const out="test-results/desktop-product";fs.mkdirSync(out,{recursive:true});
const result=[];
async function goto(page,path){
 for(let i=0;i<3;i++){
  let response=await page.goto(base+path,{waitUntil:"domcontentloaded",timeout:45000});
  if(response?.status()===200){
   await page.waitForLoadState("networkidle",{timeout:9000}).catch(()=>{});
   await page.waitForTimeout(450);
   return;
  }
  if(i===2)throw Error(path+" HTTP "+response?.status());
  await page.waitForTimeout(750);
 }
}
async function pickProduct(browser){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 try{
  const candidates=["/product/p3132526876-lcr-tester-pintset","/product/p2269484082-nasadka-dlya-dreli"];
  await goto(page,"/catalog/kontrolno-vymiryuvalnyy-instrument");
  const links=await page.locator(".product-card").evaluateAll(els=>els.slice(0,6).map(el=>new URL(el.href).pathname));
  for(const p of links)candidates.push(p);
  let selected=null;
  for(const path of [...new Set(candidates)]){
   try{
    await goto(page,path);
    const available=await page.locator(".gallery-main").count()>0 && await page.locator(".buy-box").count()>0;
    if(!available)continue;
    const thumbs=await page.locator(".gallery-thumbs button").count();
    const descr=await page.locator(".pdp-description").count();
    if(!selected || thumbs>selected.thumbs)selected={path,thumbs,descr};
    if(thumbs>=2)break;
   }catch(e){console.warn("SKIP_PRODUCT",path,String(e.message));}
  }
  if(!selected)throw Error("No usable product detail page found");
  console.log("PDP_ROUTE "+JSON.stringify(selected));
  return selected.path;
 }finally{await page.close();}
}
async function snapshot(page){
 return page.evaluate(()=>{
  const rect=q=>{const el=document.querySelector(q);if(!el)return null;const r=el.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y+scrollY),w:Math.round(r.width),h:Math.round(r.height)};};
  const visible=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).display!=="none"};
  return {
    width:innerWidth,docW:document.documentElement.scrollWidth,
    gallery:rect(".gallery-main"), media:rect(".pdp-media"),
    title:rect(".pdp-details .page-title, .pdp .page-title"),
    price:rect(".pdp-price"),buy:rect(".buy-box"),
    related:rect(".pdp-related, .pdp + section .product-grid"),
    description:rect(".pdp-description"),grid:rect(".pdp"),
    photos:document.querySelectorAll(".gallery-main img").length,
    thumbs:document.querySelectorAll(".gallery-thumbs button").length,
    addButtons:[...document.querySelectorAll(".buy-box .add-btn")].filter(visible).length,
    wishButtons:[...document.querySelectorAll(".buy-box .wish-btn")].filter(visible).length,
    relatedCards:document.querySelectorAll(".product-card").length,
    namedSpecSection:document.querySelectorAll("#product-specifications").length,
    serviceItems:document.querySelectorAll(".buy-box .benefits li").length
  };
 });
}
async function previewPage(browser,route,width){
 const ctx=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:1});
 const page=await ctx.newPage();
 try{
  await goto(page,route);
  const before=await snapshot(page);
  if(width===1440)await page.screenshot({path:out+"/1440-before.png",animations:"disabled"});
  await page.addStyleTag({content:styles});
  await page.evaluate(()=>{
   const main=document.querySelector("main");const pdp=main?.querySelector(".pdp");
   if(!main||!pdp)throw Error("missing product main");
   main.classList.add("product-detail-page");
   // The live storefront already has the redesigned product DOM. The legacy
   // preview transformation below is only for older page structures; applying
   // it again selects the gallery as the details column and fails to find
   // purchase widgets even though they exist in the current layout.
   const currentMedia=pdp.querySelector(":scope > .pdp-gallery-column.pdp-media");
   const currentDetails=pdp.querySelector(":scope > .pdp-info.pdp-details");
   if(currentMedia&&currentDetails){
    if(!currentDetails.querySelector(".pdp-purchase-panel .pdp-price")||!currentDetails.querySelector(".buy-box"))
     throw Error("current product layout missing purchase widgets");
    return;
   }
   const gallery=pdp.querySelector(".gallery");
   const media=pdp.querySelector(".gallery-main")?.parentElement;
   if(!media)throw Error("missing gallery");
   const wrap=document.createElement("section");wrap.className="pdp-media";wrap.setAttribute("aria-label","Фотографії товару");
   media.before(wrap);wrap.append(media);
   const details=[...pdp.children].find(el=>el!==wrap);
   if(!details)throw Error("missing product details");
   details.classList.add("pdp-details");
   const h1=details.querySelector(".page-title");
   const brow=document.createElement("p");brow.className="pdp-eyebrow";brow.textContent="Інформація про товар";h1?.before(brow);
   const price=details.querySelector(".pdp-price");
   const buy=details.querySelector(".buy-box");
   if(!price||!buy)throw Error("purchase widgets missing");
   const purchase=document.createElement("div");purchase.className="pdp-purchase-panel";
   price.before(purchase);
   const stock=[...details.querySelectorAll(".stock-in, .stock-out")].find(el=>el.tagName==="P" && !el.closest(".buy-box"));
   const sale=details.querySelector(".sale-period");
   for(const el of [price,sale,stock,buy]){if(el)purchase.append(el);}
   const galleryMain=wrap.querySelector(".gallery-main");
   galleryMain?.querySelector("img")?.classList.add("pdp-preview-main-image");
   const image=galleryMain?.querySelector("img");
   if(image){
    const btn=document.createElement("button");btn.className="gallery-main-zoom";btn.setAttribute("aria-label","Збільшити фото");btn.type="button";
    image.before(btn);btn.append(image);
    const label=document.createElement("span");label.className="gallery-expand";label.textContent="⤢ Збільшити фото";btn.append(label);
    if(wrap.querySelectorAll(".gallery-thumbs button").length>1){
     for(const pair of [["prev","‹"],["next","›"]]){
      const control=document.createElement("button");control.type="button";control.className="gallery-arrow gallery-arrow-"+pair[0];control.textContent=pair[1];
      galleryMain.append(control);
     }
     const cnt=document.createElement("span");cnt.className="gallery-counter";cnt.textContent="Фото 1 / "+wrap.querySelectorAll(".gallery-thumbs button").length;galleryMain.append(cnt);
    }
   }
   wrap.querySelector(".gallery")?.classList.add("pdp-gallery");
   const description=main.querySelector(".pdp-description");
   if(description){
    description.id="product-description";
    const extra=document.createElement("div");extra.className="pdp-extra";description.before(extra);extra.append(description);
   }
   const related=main.querySelector(".pdp ~ section");
   if(related)related.classList.add("pdp-related");
   const benefits=details.querySelector(".buy-box .benefits");
   if(benefits){
    benefits.querySelectorAll("li").forEach((li,j)=>{
     if(j<3 && !li.querySelector("a")){
      const span=li.querySelector("span");const txt=span?.childNodes[1];
      if(txt?.nodeType===Node.TEXT_NODE){
       const link=document.createElement("a");link.href=j===2?"/info/returns":"/info/delivery-and-payment";
       link.textContent=(txt.textContent||"").trim()+" →";txt.replaceWith(link);
      }
     }
    });
   }
  });
  await page.waitForTimeout(300);
  const after=await snapshot(page);
  if(after.docW>Math.max(width,before.docW))throw Error("Introduced horizontal overflow "+JSON.stringify({before,after}));
  if(after.photos!==before.photos || after.thumbs!==before.thumbs)throw Error("Image list changed");
  if(after.serviceItems!==before.serviceItems)throw Error("Payment/delivery info removed");
  if(after.addButtons!==before.addButtons||after.wishButtons!==before.wishButtons)throw Error("Buy/favorite button missing");
  if(after.relatedCards!==before.relatedCards)throw Error("Related product cards removed");
  if(width>=1024){
   if(!after.media||after.media.w<280||!after.buy||after.buy.w<280)throw Error("Desktop purchase/gallery squeezed "+JSON.stringify(after));
   if(after.price?.y>900||after.buy.y>1000)throw Error("Price or buying button too low in desktop "+JSON.stringify(after));
  }else{
   if(!after.gallery||after.gallery.w<200)throw Error("Product gallery too narrow on phone");
  }
  if(width===1440)await page.screenshot({path:out+"/1440-proposed.png",animations:"disabled"});
  else await page.screenshot({path:out+"/"+width+"-proposed.png",animations:"disabled"});
  result.push({width,route,before,after});
  console.log("PDP_PREVIEW "+JSON.stringify({width,docWBefore:before.docW,docWAfter:after.docW,gallery:after.gallery,price:after.price,buy:after.buy,thumbs:after.thumbs,serviceItems:after.serviceItems,relatedCards:after.relatedCards}));
 }finally{await ctx.close();}
}
(async()=>{
 const b=await chromium.launch({headless:true});
 try{
  const route=await pickProduct(b);
  for(const width of widths)await previewPage(b,route,width);
 }finally{await b.close();}
 fs.writeFileSync(out+"/metrics.json",JSON.stringify(result,null,2));
})().catch(e=>{console.error("PDP_PREVIEW_FAILED",e.stack||e);process.exitCode=1;});
