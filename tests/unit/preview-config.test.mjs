import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const script = resolve("scripts/prepare-preview.mjs");
const temp = mkdtempSync(join(tmpdir(), "firma-preview-test-"));
const prod = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const staging = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const different = "cccccccccccccccccccccccccccccccc";

try {
  const configFile = join(temp, "wrangler.json");
  const fresh = (preview) => JSON.stringify({
    name: "firma-shop",
    main: "worker.ts",
    hyperdrive: [{ binding: "HYPERDRIVE", id: prod }],
    ...(preview ? { previews: {
      vars: { FIRMA_PREVIEW: "on", DB_DRIVER: "hyperdrive", SYNC_ENABLED: "off", PAGE_CACHE: "off" },
      hyperdrive: [{ binding: "HYPERDRIVE", id: preview }],
    } } : {}),
  });
  const run = (initial, id) => {
    writeFileSync(configFile, initial);
    const result = spawnSync(process.execPath, [script], {
      cwd: temp,
      env: { ...process.env, STAGING_HYPERDRIVE_ID: id },
      encoding: "utf8",
    });
    return { result, final: readFileSync(configFile, "utf8") };
  };
  let t = run(fresh(null), "");
  assert.notEqual(t.result.status, 0, "Missing ID must fail closed");
  assert.equal(t.final, fresh(null), "Failed check must leave config untouched");

  t = run(fresh(null), prod);
  assert.notEqual(t.result.status, 0, "Production ID must be rejected");
  t = run(fresh(prod), "");
  assert.notEqual(t.result.status, 0, "Committed production ID must be rejected");

  t = run(fresh(null), "not-an-id");
  assert.notEqual(t.result.status, 0, "Invalid ID must be rejected");

  t = run(fresh(staging), different);
  assert.notEqual(t.result.status, 0, "Mismatched override must fail closed");

  t = run(fresh(null), staging);
  assert.equal(t.result.status, 0, "Valid env staging ID must work");

  t = run(fresh(staging), "");
  assert.equal(t.result.status, 0, "Committed staging ID must work without Build variables");
  const cfg = JSON.parse(t.final);
  assert.equal(cfg.hyperdrive[0].id, prod, "Production binding must stay intact");
  assert.equal(cfg.previews.hyperdrive[0].id, staging);
  assert.equal(cfg.previews.vars.DB_DRIVER, "hyperdrive");
  assert.equal(cfg.previews.vars.FIRMA_PREVIEW, "on");
  assert.equal(cfg.previews.vars.SYNC_ENABLED, "off");
  assert.equal(cfg.previews.vars.PAGE_CACHE, "off");
  console.log("Preview isolation configuration: PASS");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
