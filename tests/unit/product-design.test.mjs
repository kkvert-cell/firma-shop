import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProductGallery from "../../src/components/ProductGallery.tsx";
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
