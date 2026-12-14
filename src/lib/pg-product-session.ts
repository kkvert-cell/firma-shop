// A single pg.Client for ONE product-load operation in an isolated Preview.
// Unlike global pooling, the client never escapes the caller and no session is
// shared across requests. pg.Client serializes concurrent query() calls.
// Close ONCE, after all in-flight queries settle (including failure paths).
import { markDbError } from "./db-health";

export type PgSessionRows = Record<string, unknown>[];
export type PgSessionQuery = (sql: string, params?: unknown[]) => Promise<PgSessionRows>;
export type PgSessionClient = {
  connect(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<{ rows: PgSessionRows } | Array<{ rows: PgSessionRows }>>;
  end(): Promise<void>;
  on(event: "error", handler: (error: Error & { code?: string }) => void): unknown;
};
const safeCode = (err: unknown): string => {
  const c = (err as { code?: unknown } | null)?.code;
  return typeof c === "string" && /^[A-Z0-9_]{1,20}$/.test(c) ? c : "UNKNOWN";
};

export async function runProductPgSession<T>(
  createClient: () => PgSessionClient,
  work: (query: PgSessionQuery) => Promise<T>,
): Promise<T> {
  let client: PgSessionClient | undefined;
  let phase: "connect" | "query" | "cleanup" = "connect";
  const pending = new Set<Promise<PgSessionRows>>();
  try {
    client = createClient();
    client.on("error", (err) => {
      if (phase === "cleanup") {
        console.warn("[firma-db] product pg socket cleanup event", { phase, code: safeCode(err) });
        return;
      }
      markDbError();
      console.error("[firma-db] product pg socket error", { phase, code: safeCode(err) });
    });
    await client.connect();
    phase = "query";
    const connected = client;
    const query: PgSessionQuery = (sql, params) => {
      const call = Promise.resolve()
        .then(() => connected.query(sql, params))
        .then((result) => Array.isArray(result) ? (result[result.length - 1]?.rows ?? []) : result.rows)
        .catch((err: unknown) => {
          markDbError();
          console.error("[firma-db] product pg query failed", { phase: "query", code: safeCode(err) });
          throw err;
        });
      pending.add(call);
      void call.then(
        () => { pending.delete(call); },
        () => { pending.delete(call); },
      );
      return call;
    };
    return await work(query);
  } catch (err) {
    markDbError();
    console.error("[firma-db] product pg operation failed", { phase, code: safeCode(err) });
    throw err;
  } finally {
    // Promise.all in the caller may reject before other queries complete.
    // Do not close the connection until the remaining queued queries settle.
    await Promise.allSettled([...pending]);
    phase = "cleanup";
    await client?.end().catch(() => undefined);
  }
}
