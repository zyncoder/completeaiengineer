// Serves the course (static files in site/) and keeps an online copy of progress for syncing.
//
//   GET    /api/progress   -> 200 { version, state } or 404
//   PUT    /api/progress   { version, state } -> 200 { version } or 409 { version, state }
//   DELETE /api/progress   -> 204
//
// The caller proves who they are with a random key, made in their browser. There are no
// accounts and no personal details. Only a hash of the key is stored.

const MAX_BYTES = 400_000;
const KEY = /^[a-z2-7]{32}$/; // 160 random bits in base32

const json = (status, body, headers = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
const fail = (status, code, message, headers) => json(status, { error: { code, message } }, headers);

async function hash(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function progress(request, env) {
  if (!["GET", "PUT", "DELETE"].includes(request.method))
    return fail(405, "method_not_allowed", "Use GET, PUT or DELETE.", { Allow: "GET, PUT, DELETE" });

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await env.LIMIT.limit({ key: ip })).success)
    return fail(429, "rate_limited", "Too many requests. Try again in a minute.", { "Retry-After": "60" });

  const key = (request.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  if (!KEY.test(key)) return fail(401, "bad_key", "Send a valid sync key.");
  const id = await hash(key);
  const load = () => env.DB.prepare("SELECT version, state FROM progress WHERE id = ?").bind(id).first();
  const send = (status, row) => json(status, { version: row.version, state: JSON.parse(row.state) });

  if (request.method === "GET") {
    const row = await load();
    return row ? send(200, row) : fail(404, "not_found", "No progress is saved for this key.");
  }
  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM progress WHERE id = ?").bind(id).run();
    return new Response(null, { status: 204 });
  }

  const length = Number(request.headers.get("Content-Length"));
  if (!length) return fail(411, "length_required", "Send a Content-Length header.");
  if (length > MAX_BYTES) return fail(413, "too_large", "Progress is too large to sync.");
  let body;
  try { body = await request.json(); } catch { return fail(400, "bad_json", "The body is not valid JSON."); }
  const { version, state } = body ?? {};
  if (!Number.isInteger(version) || version < 0 || !state || typeof state !== "object" || Array.isArray(state))
    return fail(422, "bad_body", "Send { version, state }.");

  // Each write names the version it was based on. If another device got there first, nothing
  // is written: the caller receives the newer copy, merges and tries again.
  const text = JSON.stringify(state), now = Date.now();
  const result = version === 0
    ? await env.DB.prepare("INSERT INTO progress (id, version, state, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT (id) DO NOTHING").bind(id, text, now).run()
    : await env.DB.prepare("UPDATE progress SET version = version + 1, state = ?, updated_at = ? WHERE id = ? AND version = ?").bind(text, now, id, version).run();
  if (result.meta.changes) return json(200, { version: version + 1 });
  const row = await load();
  return row ? send(409, row) : fail(404, "not_found", "The online copy was deleted.");
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (pathname !== "/api/progress") return fail(404, "not_found", "There is no such endpoint.");
    try {
      return await progress(request, env);
    } catch (e) {
      console.error(JSON.stringify({ event: "api_error", method: request.method, message: String(e?.message ?? e) }));
      return fail(500, "server_error", "Something went wrong. Your progress in this browser is safe.");
    }
  },
};
