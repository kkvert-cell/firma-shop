// Optional compatibility with the custom Cloudflare Workers Builds Preview command.
// The preferred staging ID is committed under wrangler.json -> previews.hyperdrive,
// so the default "npx wrangler preview" also works without build variables.
// An optional STAGING_HYPERDRIVE_ID must match the committed Preview binding.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const path = resolve(process.cwd(), "wrangler.json");
const cfg = JSON.parse(readFileSync(path, "utf8"));
const prodBindings = cfg.hyperdrive || [];
const previewBinding = cfg.previews?.hyperdrive?.find((x) => x.binding === "HYPERDRIVE");
const fileId = String(previewBinding?.id ?? "").trim();
const envId = (process.env.STAGING_HYPERDRIVE_ID || "").trim();
const stagingId = envId || fileId;
const valid = (v) => /^[0-9a-f]{32}$/i.test(v);

if (!valid(stagingId)) {
  console.error("[preview] Missing/invalid staging Hyperdrive ID. No Preview was deployed.");
  process.exit(1);
}
if (envId && fileId && envId.toLowerCase() !== fileId.toLowerCase()) {
  console.error("[preview] Build variable does not match configured staging Hyperdrive ID; refusing deployment.");
  process.exit(1);
}
if (!prodBindings.some((binding) => binding.binding === "HYPERDRIVE")) {
  console.error("[preview] Production HYPERDRIVE binding missing; refusing deployment.");
  process.exit(1);
}
if (prodBindings.some((binding) => String(binding.id).toLowerCase() === stagingId.toLowerCase())) {
  console.error("[preview] Refusing Preview access to production Hyperdrive.");
  process.exit(1);
}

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
console.log("[preview] Staging Hyperdrive verified; Preview configured read-only and noindex.");
