// Request-local PostgreSQL connection reuse.
// NEVER store the client/pool across Worker invocations. The caller owns
// the entire lifetime; up to two connections are shared only within its
// awaited callback. This module performs no I/O until the callback runs.
export type PgPhase = "connect" | "query" | "idle" | "cleanup";
export type PgRows = Record<string, unknown>[];
export type PgResult = { rows: PgRows } | { rows: PgRows }[];
export type ScopedPgClient = {
  connect(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<PgResult>;
  end(): Promise<void>;
  on(event: "error", listener: (error: Error) => void): unknown;
};
export type Query = (sql: string, params?: unknown[]) => Promise<PgRows>;

type Slot = {
  client: ScopedPgClient;
  busy: boolean;
  failed: boolean;
  phase: PgPhase;
};

export async function withScopedPgClients<T>(
  createClient: () => ScopedPgClient,
  callback: (query: Query) => Promise<T>,
  onFault: (error: unknown, phase: PgPhase) => void,
  maxClients = 2,
): Promise<T> {
  if (!Number.isInteger(maxClients) || maxClients < 1 || maxClients > 2)
    throw new Error("Expected 1 or 2 request-scoped PostgreSQL clients");

  const slots: Slot[] = [];
  const waiting: Array<() => void> = [];
  const pending = new Set<Promise<PgRows>>();
  let closed = false;

  const wakeOne = () => waiting.shift()?.();
  async function acquire(): Promise<Slot> {
    for (;;) {
      if (closed) throw new Error("PostgreSQL request scope already closed");
      const free = slots.find((s) => !s.busy && !s.failed);
      if (free) {
        free.busy = true;
        return free;
      }
      const broken = slots.find((s) => !s.busy && s.failed);
      if (broken) {
        slots.splice(slots.indexOf(broken), 1);
        broken.phase = "cleanup";
        try { await broken.client.end(); } catch { /* connection already broken */ }
        continue;
      }
      if (slots.length < maxClients) {
        const client = createClient();
        const slot: Slot = { client, busy: true, failed: false, phase: "connect" };
        client.on("error", (error) => {
          if (slot.phase === "cleanup") return;
          slot.failed = true;
          onFault(error, slot.phase);
          // A queued caller must not get stuck behind a dead idle socket.
          if (!slot.busy) wakeOne();
        });
        slots.push(slot);
        return slot;
      }
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
  }

  async function execute(sql: string, params?: unknown[]): Promise<PgRows> {
    const slot = await acquire();
    try {
      if (slot.phase === "connect") {
        await slot.client.connect();
        slot.phase = "idle";
      }
      if (slot.failed) throw new Error("PostgreSQL connection failed");
      slot.phase = "query";
      const result = await slot.client.query(sql, params);
      slot.phase = "idle";
      if (slot.failed) throw new Error("PostgreSQL connection failed");
      return Array.isArray(result) ? result[result.length - 1]?.rows ?? [] : result.rows;
    } catch (error) {
      slot.failed = true;
      onFault(error, slot.phase);
      throw error;
    } finally {
      slot.busy = false;
      wakeOne();
    }
  }

  const run: Query = (sql, params) => {
    if (closed) return Promise.reject(new Error("PostgreSQL request scope already closed"));
    const task = execute(sql, params);
    pending.add(task);
    // Track both success and rejection without creating an unhandled .finally() promise.
    void task.then(() => pending.delete(task), () => pending.delete(task));
    return task;
  };

  try {
    return await callback(run);
  } finally {
    // In case callback throws while its Promise.all queries are still running,
    // drain them before closing their clients.
    await Promise.allSettled([...pending]);
    closed = true;
    for (const slot of slots) {
      slot.phase = "cleanup";
    }
    await Promise.allSettled(slots.map(async ({ client }) => {
      try { await client.end(); } catch { /* best effort after query has settled */ }
    }));
  }
}
