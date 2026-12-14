// EXPERIMENT ONLY: inspect built maps without printing source names/content.
// A source map can embed private code; the CI artifact contains COUNTS ONLY.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const traced = ".open-next/server-functions/default/.next/server";
const handlerMap = ".open-next/server-functions/default/handler.mjs.map";
const dryRun = ".wrangler-map-experiment";

function findMaps(root) {
  if (!existsSync(root)) return [];
  const todo = [root], output = [];
  while (todo.length) {
    const dir = todo.pop();
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, e.name);
      if (e.isDirectory()) todo.push(file);
      else if (e.isFile() && e.name.endsWith(".map")) output.push(file);
    }
  }
  return output;
}
function sourcesOf(map) {
  const sources = [...(Array.isArray(map.sources) ? map.sources : [])];
  for (const section of map.sections ?? []) {
    if (section.map) sources.push(...sourcesOf(section.map));
  }
  return sources;
}
function statsFor(file) {
  if (!existsSync(file)) return { exists: false };
  const bytes = statSync(file).size;
  if (bytes > 150 * 1024 * 1024) return { exists: true, bytes, tooLarge: true };
  const json = JSON.parse(readFileSync(file, "utf8"));
  const sources = sourcesOf(json);
  const isApp = (s) => /(^|[\/])src[\/](app|components|lib)[\/]/.test(s);
  return {
    exists: true, bytes, sources: sources.length,
    appSources: sources.filter(isApp).length,
    contentEmbedded: Array.isArray(json.sourcesContent)
  };
}
const finalMaps = findMaps(dryRun);
const report = {
  scope: "Only metadata from local CI build and Wrangler dry-run; not deployed",
  copiedNextMaps: findMaps(traced).length,
  handlerMap: statsFor(handlerMap),
  finalMapsFound: finalMaps.length,
  finalWorkerMaps: finalMaps.map(statsFor)
};
mkdirSync("test-results", { recursive: true });
writeFileSync("test-results/sourcemap-experiment.json", JSON.stringify(report, null, 2) + "\n");
console.log("SOURCEMAP_EXPERIMENT_AUDIT " + JSON.stringify(report));
if (report.copiedNextMaps === 0) throw new Error("No Next source maps reached the traced server");
if (!report.handlerMap.exists || report.handlerMap.appSources === 0) {
  throw new Error("Handler source map does not reach original application sources");
}
if (finalMaps.length === 0 || !report.finalWorkerMaps.some(m => m.appSources > 0)) {
  throw new Error("Wrangler dry-run did not emit a source map reaching original application sources");
}
