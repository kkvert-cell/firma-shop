import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import CategorySubcategories from '../../src/components/CategorySubcategories.tsx';
import ProductCard from '../../src/components/ProductCard.tsx';

const subs=Array.from({length:13},(_,i)=>({id:'c'+i,name:'Група '+i,slug:'group-'+i,n:i+1,image:null}));
test('subcategory section keeps all 13 navigable links server-rendered, with desktop progressive reveal',()=>{
 const html=renderToStaticMarkup(React.createElement(CategorySubcategories,{subs}));
 assert.equal((html.match(/class="sub-tile(?: catalog-sub-extra)?"/g)||[]).length,13);
 assert.equal((html.match(/catalog-sub-extra/g)||[]).length,5);
 assert.match(html,/aria-expanded="false"/);
 assert.match(html,/Показати всі підкатегорії/);
 for(let i=0;i<13;i++)assert(html.includes('/catalog/group-'+i));
});
test('category subnavigation does not add needless button for 8 or fewer children',()=>{
 const html=renderToStaticMarkup(React.createElement(CategorySubcategories,{subs:subs.slice(0,8)}));
 assert(!html.includes('catalog-sub-toggle'));
 assert.equal((html.match(/catalog-sub-extra/g)||[]).length,0);
});
test('catalog cards have honest stock/price and a single product link; other contexts unchanged',()=>{
 const product={id:'p1',name:'Вимірювальний інструмент',slug:'real-sku',price:200,oldPrice:null,saleUntil:null,isAvailable:true,vendorCode:'A100',image:null};
 const html=renderToStaticMarkup(React.createElement(ProductCard,{p:product,catalog:true}));
 assert.match(html,/\/product\/real-sku/);
 assert.match(html,/В наявності/);
 assert.match(html,/Переглянути товар/);
 const plain=renderToStaticMarkup(React.createElement(ProductCard,{p:product}));
 assert(!plain.includes('catalog-product-cta'));
 assert.equal((html.match(/href="/g)||[]).length,1);
});
