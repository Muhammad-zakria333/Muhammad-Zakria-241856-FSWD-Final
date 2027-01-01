const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const port = 3199;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pal-"));
let server, token;
const call = async (url, body) => {
  const r = await fetch(`http://127.0.0.1:${port}/${url}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
before(async () => {
  const env = {
    ...process.env,
    PORT: String(port),
    DB_FILE: path.join(dir, "t.sqlite"),
  };
  delete env.DATABASE_URL;
  delete env.REDIS_URL;
  server = spawn(process.execPath, ["dist/main.js"], { env, stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://127.0.0.1:${port}/health`).catch(() => null)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  token = (await call("login", { name: "curator", password: "curator-local" }))
    .body.token;
});
after(() => {
  server.kill();
});
const open = { key: "k1", version: 0, action: "open" };
test("identical retry returns the original success", async () => {
  const first = await call("api/folio/retry", open);
  const again = await call("api/folio/retry", open);
  assert.equal(again.status, first.status);
  assert.deepEqual(again.body, first.body);
  assert.equal((await call("api/folio/retry/events")).body.length, 1);
});
test("reused key with another meaning conflicts", async () => {
  const r = await call("api/folio/retry", {
    key: "k1",
    version: 1,
    action: "submit",
  });
  assert.equal(r.status, 409);
});
test("unknown field is rejected", async () => {
  const r = await call("api/folio/other", { ...open, extra: 1 });
  assert.equal(r.status, 400);
});
test("two commands on one version cannot both win", async () => {
  const both = await Promise.all(
    ["r1", "r2"].map((key) => call("api/folio/race", { ...open, key })),
  );
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
});
test("rejected arrangement explains itself", async () => {
  const r = await call("api/folio/retry/check", { key: "A+/B+" });
  assert.equal(r.body.admitted, false);
  assert.ok(r.body.reasons.length);
});
test("malformed check is a 400", async () => {
  assert.equal((await call("api/folio/retry/check", {})).status, 400);
});
