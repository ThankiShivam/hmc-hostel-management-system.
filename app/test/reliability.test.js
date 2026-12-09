const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createApp } = require("../server");

async function withServer(db, run, logger = { error() {} }) {
  const server = createApp(db, { logger }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    await run("http://127.0.0.1:" + server.address().port);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test("report pagination uses validated bound parameters and preserves array responses", async () => {
  const calls = [];
  await withServer({ async query(sql, params) { calls.push({ sql, params }); return { rows: [{ ok: true }] }; } }, async root => {
    for (const endpoint of ["occupancy", "complaints", "payments"]) {
      const res = await fetch(root + "/api/" + endpoint + "?limit=2&offset=3");
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("X-Page-Limit"), "2");
      assert.equal(res.headers.get("X-Page-Offset"), "3");
      assert.deepEqual(await res.json(), [{ ok: true }]);
      assert.match(calls.at(-1).sql, /ORDER BY[\s\S]*LIMIT \$1 OFFSET \$2$/);
      assert.deepEqual(calls.at(-1).params, [2, 3]);
    }
    await fetch(root + "/api/occupancy");
    assert.deepEqual(calls.at(-1).params, [50, 0]);
    await fetch(root + "/api/occupancy?limit=200&offset=100000");
    assert.deepEqual(calls.at(-1).params, [200, 100000]);
    const count = calls.length;
    for (const query of ["limit=0", "limit=201", "limit=-1", "limit=1.5", "limit=abc", "limit=", "offset=-1", "offset=100001", "limit=1&limit=2", "limit[x]=2"]) {
      assert.equal((await fetch(root + "/api/occupancy?" + query)).status, 400, query);
    }
    assert.equal(calls.length, count, "invalid parameters must not query the database");
  });
});

test("liveness survives database failure while readiness and reports fail safely", async () => {
  const logs = [];
  const db = { async query() { throw Object.assign(new Error("postgres://user:secret@host SQL private details"), { code: "08006" }); } };
  await withServer(db, async root => {
    assert.equal((await fetch(root + "/health/live")).status, 200);
    for (const route of ["/health/ready", "/api/occupancy", "/api/complaints", "/api/payments", "/"]) {
      const res = await fetch(root + route);
      assert.equal(res.status, 503);
      assert.doesNotMatch(await res.text(), /secret|postgres|SQL|stack/);
    }
    assert.equal(logs.length, 5);
    assert.deepEqual(logs[1], { event: "request_failed", route: "/api/occupancy", code: "08006" });
    assert.doesNotMatch(JSON.stringify(logs), /secret|private/);
  }, { error(event) { logs.push(event); } });
});

test("readiness queries the dependency", async () => {
  let query;
  await withServer({ async query(sql) { query = sql; return { rows: [] }; } }, async root => {
    const res = await fetch(root + "/health/ready");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "ready" });
    assert.equal(query, "SELECT 1");
  });
});
