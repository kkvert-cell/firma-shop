import assert from "node:assert/strict";
import { test } from "node:test";
import { getProductBySlug } from "../../src/lib/catalog.ts";

const fixture = { id: "demo", slug: "demo-product", categoryId: "category1", categoryPath: "Каталог > Паяльники", name: "Товар", description: "Опис товару" };
function makeRunner(found = true) {
  const statements = [];
  const run = async (sql, params=[]) => {
    statements.push({ sql, params });
    if (sql.includes('FROM "Product" p') && sql.includes('JOIN "Category" c')) return found ? [fixture] : [];
    if (sql.includes('FROM "ProductImage"')) return [{ url: "https://example.com/demo.jpg", altText: null }];
    if (sql.includes('FROM "ProductAttributeValue"')) return [{ name: "Напруга", unit: "В", value: "220" }];
    if (sql.includes('ORDER BY random() LIMIT 4')) return [{ id: "similar", name: "Аналог" }];
    if (sql.includes('WHERE path = ANY($1::text[])')) return [{ name: "Каталог", slug: "catalog" }];
    throw Error("Unexpected query in fake: " + sql.slice(0,100));
  };
  return { run, statements };
}

test("product page skips unused attribute query without changing visible product fields", async () => {
 const fake=makeRunner();
 const result=await getProductBySlug(fake.run,"demo-product",{includeAttributes:false});
 assert(result);
 assert.equal(fake.statements.length,4,"product should read item, images, related and breadcrumbs only");
 assert(!fake.statements.some(x=>x.sql.includes("ProductAttributeValue")));
 assert.equal(result.product.name,fixture.name);
 assert.deepEqual(result.images,[{url:"https://example.com/demo.jpg",altText:null}]);
 assert.equal(result.related[0].id,"similar");
 assert.deepEqual(result.crumbs,[{name:"Каталог",slug:"catalog"}]);
 assert.deepEqual(result.attrs,[]);
});
test("default getProductBySlug still returns attributes for other callers", async () => {
 const fake=makeRunner();
 const result=await getProductBySlug(fake.run,"demo-product");
 assert.equal(fake.statements.length,5);
 assert.equal(result.attrs[0].name,"Напруга");
});
test("missing product does not issue any dependent queries", async () => {
 const fake=makeRunner(false);
 assert.equal(await getProductBySlug(fake.run,"missing",{includeAttributes:false}),null);
 assert.equal(fake.statements.length,1);
});
test("loadProduct permanently opts out of unused attribute reads", async () => {
 const code=(await import("node:fs")).readFileSync("src/lib/catalog.ts","utf8");
 assert.match(code,/getProductBySlug\(getRunner\(\), slug, \{ includeAttributes: false \}\)/);
});
