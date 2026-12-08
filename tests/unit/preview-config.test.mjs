import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const script = resolve("scripts/prepare-preview.mjs");
const temp = mkdtempSync(join(tmpdir(), "firma-preview-test-"));
const prod = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const staging = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
try {
  const initial = JSON.stringify({
    name: "firma-shop",
    main: "worker.ts",
    hyperdrive: [{ binding: "HYPERDRIVE", id: prod }],
  });
  const configFile = join(temp, "wrangler.json");
  const run = (id) => {
    writeFileSync(configFile, initial);
    return spawnSync(process.execPath, [script], {
      cwd: temp,
      env: { ...process.env, STAGING_HYPERDRIVE_ID: id },
      encoding: "utf8",
    });
  };
  assert.notEqual(run("").status, 0, "Missing ID must fail closed");
  assert.equal(readFileSync(configFile, "utf8"), initial, "Missing ID must leave original config");
  assert.notEqual(run(prod).status, 0, "Production ID must be rejected");
  assert.equal(readFileSync(configFile, "utf8"), initial, "Production ID must leave original config");
  assert.notEqual(run("not-an-id").status, 0, "Invalid ID must be rejected");
  assert.equal(run(staging).status, 0, "Staging ID must work");
  const cfg = JSON.parse(readFileSync(configFile, "utf8"));
  assert.equal(cfg.hyperdrive[0].id, prod, "Production Hyperdrive binding must be intact");
  assert.equal(cfg.previews.hyperdrive[0].id, staging);
  assert.equal(cfg.previews.vars.DB_DRIVER, "hyperdrive");
  assert.equal(cfg.previews.vars.FIRMA_PREVIEW, "on");
  assert.equal(cfg.previews.vars.SYNC_ENABLED, "off");
  assert.equal(cfg.previews.vars.PAGE_CACHE, "off");
  console.log("Preview isolation configuration: PASS");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
