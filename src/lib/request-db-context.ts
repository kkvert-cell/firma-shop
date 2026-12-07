// Per-HTTP/cron-invocation data. The OpenNext and Wrangler bundles may load
// separate copies of this module, so the ALS instance uses a shared global
// symbol, exactly as the existing db-health context does.
//
// IMPORTANT: store only the ALS object globally, never a live pg Client or a
// promise containing Cloudflare I/O. Each HTTP invocation gets its own Map.
import { AsyncLocalStorage } from "node:async_hooks";

export type DbRequestScope = {
  sql?: unknown;
  treeLoading?: { revision: number; promise: Promise<unknown> };
  schemaHealing?: Promise<void>;
};

const KEY = Symbol.for("firma-shop.requestDbScope");
const root = globalThis as unknown as Record<symbol, AsyncLocalStorage<DbRequestScope> | undefined>;
export const requestDbScope: AsyncLocalStorage<DbRequestScope> =
  (root[KEY] ??= new AsyncLocalStorage<DbRequestScope>());
