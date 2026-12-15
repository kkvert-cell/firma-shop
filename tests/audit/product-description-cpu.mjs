// Isolated CPU microbenchmark. No requests, database access, or deployment.
// This compares the two server-side description formatting paths under Node.
// Cloudflare Workers CPU metrics are still required to validate production impact.
import assert from "node:assert/strict";
import { parseDescription } from "../../src/lib/text-format.ts";

const paragraph = [
  "Професійний вимірювальний пристрій призначений для перевірки електричних параметрів,",
  "діагностування обладнання та визначення несправностей під час експлуатації.",
  "Зручне керування забезпечує точність вимірювання, стабільність результатів",
  "та можливість використання за різноманітних виробничих умов."
].join(" ");
const sample = Array.from({ length: 85 }, (_, i) =>
  `Опис обладнання ${i + 1}. ${paragraph}\n\n`
).join("").slice(0, 19500) +
  "\n\nОсобливості:\n• Автоматичне калібрування та налаштування\n• Стабільна робота й вимірювання";

const baseline = parseDescription(sample, { hyphenate: true });
const optimized = parseDescription(sample, { hyphenate: false });
const normalize = (blocks) => JSON.stringify(blocks)
  .replace(/\u00ad/g, "").replace(/\u00a0/g, " ");
assert(baseline.length > 10, "Long description must produce content blocks");
assert.equal(normalize(optimized), normalize(baseline),
  "Description content and block structure must remain equivalent without soft hyphens");
assert(!JSON.stringify(optimized).includes("\u00ad"),
  "Browser-hyphenation path must not insert server-side soft hyphens");

function measure(hyphenate, iterations = 5) {
  const cpuStart = process.cpuUsage();
  const wallStart = process.hrtime.bigint();
  for (let i = 0; i < iterations; i++) parseDescription(sample, { hyphenate });
  const used = process.cpuUsage(cpuStart);
  return {
    cpuMsPerDescription: (used.user + used.system) / 1000 / iterations,
    wallMsPerDescription: Number(process.hrtime.bigint() - wallStart) / 1e6 / iterations
  };
}
// Warm both paths so the comparison focuses on recurring requests, not module loading.
measure(true, 2);
measure(false, 2);
const oldCpu = [], newCpu = [];
for (let round = 0; round < 5; round++) {
  const firstOld = round % 2 === 0;
  const a = measure(firstOld);
  const b = measure(!firstOld);
  oldCpu.push((firstOld ? a : b).cpuMsPerDescription);
  newCpu.push((firstOld ? b : a).cpuMsPerDescription);
}
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const oldMedian = median(oldCpu), newMedian = median(newCpu);
console.log("DESCRIPTION_CPU_MICROBENCH " + JSON.stringify({
  chars: sample.length,
  paragraphs: baseline.length,
  oldCpuMs: Number(oldMedian.toFixed(3)),
  newCpuMs: Number(newMedian.toFixed(3)),
  ratio: Number((oldMedian / Math.max(newMedian, 0.001)).toFixed(2)),
  scope: "Node CPU microbenchmark only; not Cloudflare Workers measurement"
}));
