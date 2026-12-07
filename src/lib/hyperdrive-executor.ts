// Cloudflare Hyperdrive owns the database pool and closes Worker-side sockets at
// the end of an invocation. One pg Client per request-scoped runner is enough;
// node-postgres queues concurrent client.query() calls on that connection.
// Never store a Client or an in-flight connection at module/global scope.
export type PgQueryRows = Record<string, unknown>[];
export type PgQueryResult = { rows: PgQueryRows };
export type HyperdriveClient = {
  connect(): Promise<unknown>;
  query(text: string, params?: unknown[]): Promise<PgQueryResult | PgQueryResult[]>;
};

// Client is constructed *lazily*, after the first SQL invocation. Multiple
// concurrent queries share the connection handshake instead of opening sockets.
export function createHyperdriveExecutor(newClient: () => HyperdriveClient) {
  let ready: Promise<HyperdriveClient> | undefined;
  return async (text: string, params?: unknown[]): Promise<PgQueryRows> => {
    ready ??= (async () => {
      const client = newClient();
      await client.connect();
      return client;
    })();
    const client = await ready;
    const result = await client.query(text, params);
    return Array.isArray(result) ? (result[result.length - 1]?.rows ?? []) : result.rows;
  };
}
