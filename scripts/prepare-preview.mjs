// Prepare a safe, read-only Cloudflare Worker Preview without committing resource IDs.
// Cloudflare Workers Builds: Preview command:
//   node scripts/prepare-preview.mjs && npx wrangler preview
// Workers Builds build variable: STAGING_HYPERDRIVE_ID (32 hex chars; NOT the production ID).
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const path = resolve(process.cwd(), "wrangler.json");
const stagingId = (process.env.STAGING_HYPERDRIVE_ID || "").trim();

if (!/^[0-9a-f]{32}$/i.test(stagingId)) {
  console.error("[preview] STAGING_HYPERDRIVE_ID is missing or invalid. Create a separate staging Supabase database and staging Hyperdrive, then configure this build variable in Cloudflare. No Preview was deployed.");
  process.exit(1);
}

const cfg = JSON.parse(readFileSync(path, "utf8"));
const prodBindings = cfg.hyperdrive || [];
if (prodBindings.some((binding) => String(binding.id).toLowerCase() === stagingId.toLowerCase())) {
  console.error("[preview] Refusing to connect Worker Preview to production Hyperdrive. No Preview was deployed.");
  process.exit(1);
}
if (!prodBindings.some((binding) => binding.binding === "HYPERDRIVE")) {
  console.error("[preview] Expected production HYPERDRIVE binding is missing. No Preview was deployed.");
  process.exit(1);
}

// This file is modified only in the ephemeral CI checkout, after OpenNext built the Worker.
// Production configuration and any committed repository files remain untouched.
cfg.previews = {
  ...(cfg.previews || {}),
  vars: {
    ...(cfg.previews?.vars || {}),
    FIRMA_PREVIEW: "on",
    DB_DRIVER: "hyperdrive",
    SYNC_ENABLED: "off",
    PAGE_CACHE: "off",
  },
  hyperdrive: [{ binding: "HYPERDRIVE", id: stagingId }],
};

writeFileSync(path, JSON.stringify(cfg, null, 2) + "\n");
console.log("[preview] Separate staging Hyperdrive configured; preview is read-only and noindex.");
