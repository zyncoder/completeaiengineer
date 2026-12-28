// Needs the Worker running:  npm run db:local && npm run dev   then   npm run test:api
import test from "node:test";
import assert from "node:assert/strict";
const BASE = process.env.BASE_URL ?? "http://localhost:8787";
const newKey = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => "abcdefghijklmnopqrstuvwxyz234567"[b & 31]).join("");
const call = async (method, key, body) => {
  const r = await fetch(`${BASE}/api/progress`, { method, headers: key ? { Authorization: `Bearer ${key}` } : {}, body: body && JSON.stringify(body) });
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
};

test("saves, detects a conflict, and deletes", async () => {
  const key = newKey();
  assert.equal((await call("GET", key)).status, 404);
  assert.deepEqual(await call("PUT", key, { version: 0, state: { a: 1 } }), { status: 200, body: { version: 1 } });
  assert.deepEqual(await call("PUT", key, { version: 0, state: { b: 1 } }), { status: 409, body: { version: 1, state: { a: 1 } } });
  assert.equal((await call("PUT", key, { version: 1, state: { c: 1 } })).body.version, 2);
  assert.deepEqual((await call("GET", key)).body, { version: 2, state: { c: 1 } });
  assert.equal((await call("GET", newKey())).status, 404, "another key sees nothing");
  assert.equal((await call("DELETE", key)).status, 204);
  assert.equal((await call("PUT", key, { version: 2, state: {} })).status, 404, "a deleted copy does not come back by itself");
});
test("only one of several simultaneous writes wins", async () => {
  const key = newKey();
  const results = await Promise.all([1, 2, 3, 4].map((n) => call("PUT", key, { version: 0, state: { n } })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
  await call("DELETE", key);
});
test("refuses bad requests", async () => {
  assert.equal((await call("GET")).status, 401);
  assert.equal((await call("GET", "short")).status, 401);
  assert.equal((await call("PUT", newKey(), { version: "1", state: {} })).status, 422);
  assert.equal((await call("PUT", newKey(), { version: 0, state: { x: "y".repeat(500_000) } })).status, 413);
  assert.equal((await call("POST", newKey(), {})).status, 405);
  assert.equal((await fetch(`${BASE}/api/other`)).status, 404);
});
test("serves the course with security headers", async () => {
  const r = await fetch(BASE);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("Content-Security-Policy"), /frame-src https:\/\/www\.youtube-nocookie\.com/);
});
