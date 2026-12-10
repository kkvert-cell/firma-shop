import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAvailableShowcaseProducts } from '../../src/lib/catalog.ts';

test('available showcase enforces visibility, real price, image, stable order and limit',async()=>{
  let statement='',params=null;
  const rows=[{id:'real',slug:'real-tool',price:1200,isAvailable:true,image:'image.webp',name:'Товар',oldPrice:null,saleUntil:null,vendorCode:null}];
  const run=async(sql,p)=>{statement=sql;params=p;return rows};
  const output=await getAvailableShowcaseProducts(run,8);
  assert.equal(output,rows);
  assert.match(statement,/p\."isHidden" = false/);
  assert.match(statement,/p\."isAvailable" = true/);
  assert.match(statement,/p\.price > 0/);
  assert.match(statement,/EXISTS \(SELECT 1 FROM "ProductImage"/);
  assert.match(statement,/ORDER BY p\."updatedAt" DESC, p\.id ASC/);
  assert.deepEqual(params,[8]);
});
test('showcase clamps input limit and does not interpolate user input into SQL',async()=>{
  let p;const run=async(_sql,params)=>{p=params;return []};
  await getAvailableShowcaseProducts(run,999);
  assert.deepEqual(p,[12]);
  await getAvailableShowcaseProducts(run,-10);
  assert.deepEqual(p,[1]);
});
test('showcase propagates DB failures instead of inventing product data',async()=>{
  await assert.rejects(getAvailableShowcaseProducts(async()=>{throw Error('database unavailable')}),/database unavailable/);
});
