// Read-only check of Source Maps in the Cloudflare/OpenNext build output.
// Never print or upload map contents: they can include source code and secrets.
// A missing map is reported, not treated as a production build failure.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

function reference(file) {
  if (!existsSync(file)) return { exists: false, mapReference: null };
  const size = statSync(file).size;
  const len = Math.min(4096, size);
  const fd = openSync(file, "r");
  const buffer = Buffer.alloc(len);
  try { readSync(fd, buffer, 0, len, size - len); }
  finally { closeSync(fd); }
  const found = [...buffer.toString("utf8").matchAll(/sourceMappingURL=([^\s*]+)/g)];
  const url = found.at(-1)?.[1] ?? null;
  // Do not log arbitrary sourceMappingURL values (they can contain inline data).
  return { exists: true, bytes: size, mapReference: url === null ? "missing" : url.startsWith("data:") ? "inline" : "external" };
}

function directoryCounts(root) {
  if (!existsSync(root)) return { exists: false, js: 0, maps: 0 };
  let js = 0, maps = 0, visited = 0;
  const pending = [root];
  while (pending.length) {
    const dir = pending.pop();
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (++visited > 40000) throw new Error("Source map audit traversal limit exceeded");
      if (ent.isDirectory()) pending.push(join(dir, ent.name));
      else if (ent.isFile()) {
        if (/\.(?:js|mjs|cjs)$/.test(ent.name)) js++;
        if (/\.(?:js|mjs|cjs)\.map$/.test(ent.name)) maps++;
      }
    }
  }
  return { exists: true, js, maps };
}

function mapMetadata(file) {
  if (!existsSync(file)) return { exists: false };
  const bytes = statSync(file).size;
  if (bytes > 16 * 1024 * 1024) return { exists: true, bytes, tooLargeToInspect: true };
  try {
    const map = JSON.parse(readFileSync(file, "utf8"));
    const sources = Array.isArray(map.sources) ? map.sources : [];
    return {
      exists: true, bytes, sources: sources.length,
      appSources: sources.filter((x) => /(?:^|\/)src\/(?:app|lib|components)\//.test(x)).length,
      embeddedSourceContent: Array.isArray(map.sourcesContent),
    };
  } catch {
    return { exists: true, bytes, readableJson: false };
  }
}

const worker = ".open-next/worker.js";
const server = ".open-next/server-functions/default/handler.mjs";
const report = {
  scope: "Build artifact inspection only; not proof that Cloudflare uploaded or applied maps",
  worker: reference(worker),
  workerMap: mapMetadata(worker + ".map"),
  serverHandler: reference(server),
  serverHandlerMap: mapMetadata(server + ".map"),
  nextServer: directoryCounts(".next/server"),
  tracedServer: directoryCounts(".open-next/server-functions/default/.next/server"),
};
report.chainToOriginalSource = report.serverHandlerMap.exists && report.serverHandlerMap.appSources > 0 ? "possible" : "not-verified";
mkdirSync("test-results", { recursive: true });
writeFileSync("test-results/worker-source-map-audit.json", JSON.stringify(report, null, 2) + "\n");
console.log("SOURCE_MAP_AUDIT " + JSON.stringify(report));
