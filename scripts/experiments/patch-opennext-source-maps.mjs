// EXPERIMENT ONLY: patch the installed OpenNext 1.20.20 build tool in this CI
// workspace. Never run in a production deployment or postinstall hook.
// Based on opennextjs/opennextjs-cloudflare#1124; fail if upstream code differs.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const path = resolve("node_modules/@opennextjs/cloudflare/dist/cli/build/bundle-server.js");
let source = readFileSync(path, "utf8");

function replaceExactlyOne(needle, replacement, label) {
  const count = source.split(needle).length - 1;
  if (count !== 1) throw new Error("Expected exactly one " + label + " insertion point; found " + count);
  source = source.replace(needle, replacement);
}

const bundleEntry = "const result = await build({";
const copyNextMaps = [
  "// Experiment: Next emitted maps, but OpenNext tracing omitted them.",
  "    // Copy only maps corresponding to JavaScript files that survived tracing.",
  "    const originalServerDir = path.join(buildOpts.appBuildOutputPath, \".next/server\");",
  "    const tracedServerDir = path.join(dotNextPath, \"server\");",
  "    let copiedNextMaps = 0;",
  "    for (const relativeMapPath of globSync(\"**/*.js.map\", {",
  "      cwd: originalServerDir, nodir: true, windowsPathsNoEscape: true",
  "    })) {",
  "      if (!fs.existsSync(path.join(tracedServerDir, relativeMapPath.slice(0, -4)))) continue;",
  "      const targetMap = path.join(tracedServerDir, relativeMapPath);",
  "      fs.mkdirSync(path.dirname(targetMap), { recursive: true });",
  "      fs.copyFileSync(path.join(originalServerDir, relativeMapPath), targetMap);",
  "      copiedNextMaps++;",
  "    }",
  "    if (copiedNextMaps < 1) throw new Error(\"Source-map experiment: no traced Next.js server source maps copied\");",
  "    console.log(\"SOURCEMAP_EXPERIMENT_NEXT_MAPS \" + copiedNextMaps);",
  "    const result = await build({"
].join("\n");
replaceExactlyOne(bundleEntry, copyNextMaps, "esbuild call");
replaceExactlyOne("metafile: true,", "metafile: true,\n        sourcemap: true,", "esbuild sourcemap option");

// OpenNext rewrites esbuild's __require helper AFTER emitting the map. A
// shorter replacement would invalidate subsequent column positions.
const startMark = "export function patchRequireHelper(code) {";
const start = source.indexOf(startMark);
if (start < 0 || source.indexOf(startMark, start + 1) !== -1) throw new Error("Unexpected patchRequireHelper function");
const end = source.indexOf("\n}", start);
if (end < 0 || end - start > 1000) throw new Error("Cannot safely locate patchRequireHelper end");
const originalBody = source.slice(start, end + 2);
if (!originalBody.includes("__require") || !originalBody.includes("require(")) {
  throw new Error("patchRequireHelper implementation differs from known release");
}
const patchedBody = [
  "export function patchRequireHelper(code) {",
  "    return code",
  "        .replace(/(?<![.#$\\w])__require\\d?\\(/g, (match) => \" \".repeat(match.length - \"require(\".length) + \"require(\")",
  "        .replace(/(?<![.#$\\w])__require\\d?\\./g, (match) => \" \".repeat(match.length - \"require.\".length) + \"require.\");",
  "}"
].join("\n");
source = source.slice(0, start) + patchedBody + source.slice(end + 2);
writeFileSync(path, source);
console.log("SOURCEMAP_EXPERIMENT_PATCHED: local node_modules only");
