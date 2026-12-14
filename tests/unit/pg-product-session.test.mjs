import assert from "node:assert/strict";
import { test } from "node:test";
import { dbHealth } from "../../src/lib/db-health.ts";
import { runProductPgSession } from "../../src/lib/pg-product-session.ts";

class FakeClient {
  connects = 0;
  ends = 0;
  active = 0;
  peak = 0;
  calls = [];
  endedBeforeQueries = false;
  failOn = null;
  failConnect = false;
  events = {};
  tail = Promise.resolve();
  on(event, fn) { this.events[event] = fn; }
  async connect() {
    this.connects++;
    if (this.failConnect) throw Object.assign(new Error("connect failed"), { code: "ECONNRESET" });
  }
  query(sql, params) {
    const doQuery = async () => {
      assert.equal(this.ends, 0, "connection was closed with queries in flight");
      this.active++;
      this.peak = Math.max(this.active, this.peak);
      this.calls.push({ sql, params });
      await new Promise(resolve => setTimeout(resolve, 5));
      this.active--;
      if (sql === this.failOn) throw Object.assign(new Error("query failed"), { code: "57P01" });
      return { rows: [{ sql, value: params?.[0] ?? null }] };
    };
    const result = this.tail.then(doQuery);
    this.tail = result.then(() => {}, () => {});
    return result;
  }
  async end() { if (this.active !== 0) this.endedBeforeQueries = true; this.ends++; }
}

test("one client handles parallel product SELECTs; queues safely and closes once", async () => {
  const fake = new FakeClient();
  const out = await dbHealth.run({ error: false }, async () =>
    runProductPgSession(() => fake, async (run) => {
      const row = (await run("primary", ["slug"]))[0];
      const related = await Promise.all([
        run("images", [row.value]), run("attributes", [row.value]),
        run("related", [row.value]), run("breadcrumbs", [row.value]),
      ]);
      return related.map(r => r[0].sql);
    })
  );
  assert.deepEqual(out, ["images", "attributes", "related", "breadcrumbs"]);
  assert.equal(fake.connects, 1);
  assert.equal(fake.ends, 1);
  assert.equal(fake.calls.length, 5);
  assert.equal(fake.peak, 1, "node-postgres serializes queued queries");
  assert.equal(fake.endedBeforeQueries, false);
});
test("failure of one query waits for remaining Promise.all queries before end()", async () => {
  const fake = new FakeClient();
  fake.failOn = "broken";
  const state = { error: false };
  const old = console.error;
  console.error = () => {};
  try {
    await assert.rejects(dbHealth.run(state, () =>
      runProductPgSession(() => fake, (run) => Promise.all([
        run("broken"), run("next"), run("last"),
      ]))
    ), /query failed/);
  } finally { console.error = old; }
  assert.equal(state.error, true);
  assert.equal(fake.ends, 1);
  assert.equal(fake.calls.length, 3);
  assert.equal(fake.endedBeforeQueries, false);
});
test("failed connect releases client and marks only current DB health context", async () => {
  const fake = new FakeClient();
  fake.failConnect = true;
  const state = { error: false };
  const old = console.error; console.error = () => {};
  try {
    await assert.rejects(dbHealth.run(state, () =>
      runProductPgSession(() => fake, async () => "unreachable")
    ), /connect failed/);
  } finally { console.error = old; }
  assert.equal(state.error, true);
  assert.equal(fake.connects, 1);
  assert.equal(fake.ends, 1);
  const separate = { error: false };
  await dbHealth.run(separate, async () => {});
  assert.equal(separate.error, false);
});
