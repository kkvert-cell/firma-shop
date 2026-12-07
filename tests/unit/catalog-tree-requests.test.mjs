import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToPipeableStream} from 'react-dom/server';
import {PassThrough} from 'node:stream';
import {getCatalogTree,invalidateCatalogTree} from '../../src/lib/catalog-tree.ts';

function fakeSql({fail=false}={}){
 const state={queries:0};
 const run=async(text)=>{
  state.queries++;
  await new Promise(r=>setTimeout(r,12));
  if(fail)throw Error('simulated database failure');
  if(text.includes('FROM "Category"'))return [{id:'root',name:'Root',slug:'root',path:'Root',parentId:null,imageUrl:null}];
  if(text.includes('count(*)::int'))return [{id:'root',n:2}];
  return [];
 };
 return {state,run};
}
async function renderConcurrent(run){
 function One(){
  const tree=React.use(getCatalogTree(run));
  return React.createElement('span',null,String(tree.length));
 }
 return await new Promise((resolve,reject)=>{
  const doc=React.createElement(React.Fragment,null,React.createElement(One),React.createElement(One));
  const stream=new PassThrough();let html='';let thrown=null;
  stream.on('data',x=>html+=x.toString());
  stream.on('error',reject);
  stream.on('end',()=>thrown?reject(thrown):resolve(html));
  const result=renderToPipeableStream(doc,{
   onAllReady(){result.pipe(stream)},
   onError(err){thrown??=err}
  });
 });
}
test('React SSR concurrently requesting same cold tree performs 3 queries, not 6',async()=>{
 invalidateCatalogTree();
 const {state,run}=fakeSql();
 const html=await renderConcurrent(run);
 assert.equal(html,'<span>1</span><span>1</span>');
 assert.equal(state.queries,3);
});
test('resolved TTL cache reused; invalidation forces fresh queries',async()=>{
 invalidateCatalogTree();
 const {state,run}=fakeSql();
 await getCatalogTree(run);
 await getCatalogTree(run);
 assert.equal(state.queries,3);
 invalidateCatalogTree();
 await getCatalogTree(run);
 assert.equal(state.queries,6);
});
test('failed tree read is not cached and next read succeeds',async()=>{
 invalidateCatalogTree();
 const bad=fakeSql({fail:true});
 await assert.rejects(getCatalogTree(bad.run),/simulated database failure/);
 const good=fakeSql();
 const tree=await getCatalogTree(good.run);
 assert.equal(tree.length,1);
 assert.equal(good.state.queries,3);
});
