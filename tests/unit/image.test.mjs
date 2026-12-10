import assert from "node:assert/strict";
import { test } from "node:test";
import { thumb } from "../../src/lib/image.ts";
const regular = "https://images.prom.ua/2963261700_magnitnij-riven-rozvalu.jpg";
const signed = "https://images.prom.ua/19jcD2_nFchqJzBWRoHo1ldteYoWIykM3xF4iJp3RU0=/2963261700_magnitnij-riven-rozvalu.jpg";
test("public originals use Prom 320px thumbnails", () => {
  assert.equal(thumb(regular,320),"https://images.prom.ua/2963261700_w320_h320_magnitnij-riven-rozvalu.jpg");
});
test("signed originals retain their token and gain an optimized size", () => {
  assert.equal(thumb(signed,320),"https://images.prom.ua/19jcD2_nFchqJzBWRoHo1ldteYoWIykM3xF4iJp3RU0=/2963261700_w320_h320_magnitnij-riven-rozvalu.jpg");
  assert(thumb(signed,160).includes("_w160_h160_"));
});
test("query parameters survive signed resize", () => {
  assert.equal(thumb(signed+"?v=2",360),"https://images.prom.ua/19jcD2_nFchqJzBWRoHo1ldteYoWIykM3xF4iJp3RU0=/2963261700_w360_h360_magnitnij-riven-rozvalu.jpg?v=2");
});
test("already resized, foreign, unknown or invalid-size URLs stay unchanged", () => {
  const sized = thumb(regular,320), signedSized = thumb(signed,320);
  assert.equal(thumb(sized,120),sized);
  assert.equal(thumb(signedSized,120),signedSized);
  assert.equal(thumb("https://other.example.com/img.jpg",160),"https://other.example.com/img.jpg");
  for(const s of [-1,0,240.5,9999,NaN]) assert.equal(thumb(signed,s),signed);
});
