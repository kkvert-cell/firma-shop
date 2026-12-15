import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProductGallery from "../../src/components/ProductGallery.tsx";
import RichText from "../../src/components/RichText.tsx";
import fs from "node:fs";

test("gallery: no images renders honest placeholder and no broken image request", () => {
 const html=renderToStaticMarkup(React.createElement(ProductGallery,{images:[],name:"Товар"}));
 assert.match(html,/Немає фото/);
 assert.doesNotMatch(html,/<img /);
});

test("gallery: one real image has accessible zoom button without misleading carousel arrows", () => {
 const html=renderToStaticMarkup(React.createElement(ProductGallery,{images:["https://example.com/item.jpg"],name:"Пруток сталевий"}));
 assert.match(html,/Збільшити фото товару: Пруток сталевий/);
 assert.match(html,/gallery-main-zoom/);
 assert.doesNotMatch(html,/gallery-arrow-prev/);
 assert.doesNotMatch(html,/gallery-thumbs/);
 assert.match(html,/<dialog/);
});

test("gallery: multiple images render named thumbnail selectors and real navigation buttons", () => {
 const html=renderToStaticMarkup(React.createElement(ProductGallery,{images:["https://example.com/1.jpg","https://example.com/2.jpg","https://example.com/3.jpg"],name:"Тестер"}));
 assert.match(html,/Попереднє фото/);
 assert.match(html,/Наступне фото/);
 assert.match(html,/Фото 1 \/ 3/);
 assert.match(html,/Фото 1 з 3/);
 assert.match(html,/Фото 2 з 3/);
 assert.match(html,/Фото 3 з 3/);
 assert.equal((html.match(/aria-pressed=/g)||[]).length,3);
 assert.match(html,/aria-pressed="true"/);
});

test("PDP hides standalone specifications while keeping description, stock/cart and SEO wiring", () => {
 const code=fs.readFileSync("src/app/product/[slug]/page.tsx","utf8");
 assert.match(code,/const \{ product: p, images, related, crumbs \} = data/);
 assert.doesNotMatch(code,/specifications\.map/);
 assert.doesNotMatch(code,/id="product-specifications"/);
 assert.doesNotMatch(code,/href="#product-specifications"/);
 assert.match(code,/id="product-description"/);
 assert.match(code,/productJsonLd/);
 assert.match(code,/breadcrumbJsonLd/);
 assert.match(code,/<AddToCart/);
 assert.match(code,/available: p\.isAvailable/);
 assert.match(code,/maxQty: p\.stockExact/);
 assert.match(code,/href="\/info\/returns"/);
 assert.match(code,/href="\/info\/delivery-and-payment"/);
});


test("long public description retains complete rendered content without server soft hyphens", () => {
 const paragraph = "Професійний вимірювальний пристрій забезпечує точність діагностування обладнання за різноманітних виробничих умов.";
 const sample = Array.from({length: 180}, (_, i) => `Paragraph-${i+1}. ${paragraph}`).join("\n\n")
   + "\n\nОсобливості:\n• Зручне налаштування\n• Стабільна робота\n\nОстанній контрольний абзац TAIL987654.";
 assert(sample.length > 20000, "fixture must exceed 20,000 characters");
 const baseline = renderToStaticMarkup(React.createElement(RichText,{text:sample}));
 const candidate = renderToStaticMarkup(React.createElement(RichText,{text:sample,browserHyphenation:true}));
 const normalize = html => html.replace(/\u00ad/g,"").replace(/\u00a0/g," ");
 assert.equal(normalize(candidate),normalize(baseline),"rendered HTML must preserve structure and text apart from discretionary breaks");
 assert.match(candidate,/TAIL987654/,"the actual final content must be rendered");
 assert(!candidate.includes("\u00ad"),"public product rendering must not insert server-side soft hyphens");
 assert.match(candidate,/<ul>/);
 assert.match(candidate,/lang="uk"/);
});

test("PDP keeps the optimized SQL loader and enables browser hyphenation", () => {
 const code=fs.readFileSync("src/app/product/[slug]/page.tsx","utf8");
 assert.equal((code.match(/loadPublicProduct\(slug\)/g)||[]).length,2,"metadata and page must share the public loader");
 assert.doesNotMatch(code,/\bloadProduct\(slug\)/);
 assert.match(code,/<RichText text=\{p\.description\} browserHyphenation\s*\/>/);
});
