import assert from "node:assert/strict";
import test from "node:test";
import { getProductBySlug } from "../../src/lib/catalog";

const PRODUCT = {
  id: "p1", slug: "sample-product", name: "Sample product",
  description: "A descriptive paragraph", categoryId: "c1",
  categoryPath: "Root > Examples", price: 99, isAvailable: true
};
function fakeRun() {
  const statements = [];
  const run = async (sql, parameters) => {
    statements.push({ sql, parameters });
    if (sql.includes("WHERE p.slug = $1")) return [PRODUCT];
    if (sql.includes('FROM "ProductImage"')) return [{ url: "/sample.jpg", altText: null }];
    if (sql.includes('FROM "ProductAttributeValue"')) return [{ name: "Color", unit: null, value: "Blue" }];
    if (sql.includes('WHERE path = ANY')) return [{ name: "Root", slug: "root" }, { name: "Examples", slug: "examples" }];
    if (sql.includes("ORDER BY random()")) return [{ id: "related1", name: "Related" }];
    throw new Error("Unexpected SQL in product test");
  };
  return { run, statements };
}
test("public product skips only the unused attribute query", async () => {
  const { run, statements } = fakeRun();
  const data = await getProductBySlug(run, "sample-product", { includeAttributes: false });
  assert.equal(data?.product.name, "Sample product");
  assert.deepEqual(data?.attrs, []);
  assert.deepEqual(data?.images.map(x => x.url), ["/sample.jpg"]);
  assert.deepEqual(data?.crumbs.map(x => x.slug), ["root", "examples"]);
  assert.equal(data?.related.length, 1);
  assert.equal(statements.length, 4, "one product + image + related + breadcrumbs SQL");
  assert.equal(statements.some(x => x.sql.includes('FROM "ProductAttributeValue"')), false);
});
test("default product loader retains attributes for existing consumers", async () => {
  const { run, statements } = fakeRun();
  const data = await getProductBySlug(run, "sample-product");
  assert.deepEqual(data?.attrs, [{ name: "Color", unit: null, value: "Blue" }]);
  assert.equal(statements.length, 5);
});
test("a missing product does not issue follow-up SQL queries", async () => {
  let calls = 0;
  const result = await getProductBySlug(async () => { calls++; return []; }, "missing", { includeAttributes: false });
  assert.equal(result, null);
  assert.equal(calls, 1);
});
