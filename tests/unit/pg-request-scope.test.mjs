import assert from "node:assert/strict";
import test from "node:test";
import { withScopedPgClients } from "../../src/lib/pg-request-scope";

function makeFake({ queryFail = null, connectFail = false, delayMs = 3 } = {}) {
  const clients = [];
  const faults = [];
  let simultaneous = 0;
  let maxSimultaneous = 0;
  class Client {
    constructor() {
      this.events = {};
      this.connected = false;
      this.ended = false;
      this.active = false;
      this.queries = [];
      clients.push(this);
    }
    on(event, listener) { this.events[event] = listener; return this; }
    async connect() {
      if (this.connected) throw Error("duplicate connect");
      if (connectFail && clients.length === 1) throw Error("connect failure");
      this.connected = true;
    }
    async query(sql) {
      assert.equal(this.ended, false, "query after end");
      assert.equal(this.connected, true, "query without connect");
      assert.equal(this.active, false, "concurrent SQL on the same client");
      this.active = true;
      simultaneous++;
      maxSimultaneous = Math.max(maxSimultaneous, simultaneous);
      this.queries.push(sql);
      try {
        await new Promise(resolve => setTimeout(resolve, delayMs));
        if (sql === queryFail) throw Error("deliberate SQL failure");
        return { rows: [{ sql }] };
      } finally {
        this.active = false;
        simultaneous--;
      }
    }
    async end() { assert.equal(this.active, false, "ended an in-flight client"); this.ended = true; }
    emitError(err) { this.events.error?.(err); }
  }
  return { create: () => new Client(), clients, faults, onFault: (err, phase) => faults.push({ message: String(err), phase }), get maxSimultaneous() { return maxSimultaneous; } };
}
test("sequential product queries reuse exactly one connection and close it", async () => {
  const d = makeFake();
  const result = await withScopedPgClients(d.create, async run => {
    const a = await run("product");
    const b = await run("image");
    const c = await run("crumbs");
    return [a[0].sql, b[0].sql, c[0].sql];
  }, d.onFault);
  assert.deepEqual(result, ["product", "image", "crumbs"]);
  assert.equal(d.clients.length, 1);
  assert.equal(d.clients[0].connected, true);
  assert.equal(d.clients[0].ended, true);
  assert.deepEqual(d.faults, []);
});
test("parallel product queries use at most two clients, never reuse an active client", async () => {
  const d = makeFake();
  const result = await withScopedPgClients(d.create, run =>
    Promise.all(["product", "images", "related", "breadcrumbs", "extra"].map(q => run(q))),
    d.onFault, 2);
  assert.deepEqual(result.map(x => x[0].sql), ["product", "images", "related", "breadcrumbs", "extra"]);
  assert.equal(d.clients.length, 2);
  assert.equal(d.maxSimultaneous, 2);
  assert(d.clients.every(x => x.ended));
  assert.deepEqual(d.faults, []);
});
test("separate requests never share clients", async () => {
  const d = makeFake();
  for (let i = 0; i < 2; i++) {
    await withScopedPgClients(d.create, async q => q("product"), d.onFault);
  }
  assert.equal(d.clients.length, 2);
  assert(d.clients.every(x => x.ended));
  assert.notEqual(d.clients[0], d.clients[1]);
});
test("parallel query rejection drains pending tasks before any client.end()", async () => {
  const d = makeFake({ queryFail: "images", delayMs: 5 });
  await assert.rejects(withScopedPgClients(d.create, async q => {
    return Promise.all(["product", "images", "related", "crumbs"].map(x => q(x)));
  }, d.onFault), /deliberate SQL failure/);
  assert(d.clients.every(x => x.ended));
  assert(d.faults.some(x => x.phase === "query"));
});
test("connection failure is flagged and does not hang the queue", async () => {
  const d = makeFake({ connectFail: true });
  const result = await withScopedPgClients(d.create, async q => {
    await assert.rejects(q("first"), /connect failure/);
    return (await q("second"))[0].sql;
  }, d.onFault, 1);
  assert.equal(result, "second");
  assert.equal(d.clients.length, 2);
  assert(d.clients.every(x => x.ended));
});
test("late idle socket error does not leak or get reused", async () => {
  const d = makeFake();
  await withScopedPgClients(d.create, async q => {
    await q("first");
    d.clients[0].emitError(Error("socket reset"));
    await q("second");
  }, d.onFault, 1);
  assert.equal(d.clients.length, 2);
  assert(d.clients.every(x => x.ended));
  assert(d.faults.some(x => x.phase === "idle"));
});
test("callback failure without queries does not open sockets", async () => {
  const d = makeFake();
  await assert.rejects(withScopedPgClients(d.create, async () => {
    throw Error("deliberate callback failure");
  }, d.onFault), /deliberate callback failure/);
  assert.equal(d.clients.length, 0);
});
test("invalid pool size rejects before opening a socket", async () => {
  const d = makeFake();
  await assert.rejects(withScopedPgClients(d.create, async q => q("unused"), d.onFault, 3), /Expected 1 or 2/);
  assert.equal(d.clients.length, 0);
});
