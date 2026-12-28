/* Keeps an online copy of progress through the Worker. Off until the learner turns it on. */
{
const STORE = "ai-engineer-sync-v1";
const same = (a, b) => {
  const flat = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
  return flat(a) === flat(b);
};
let link = null, busy = false, again = false, timer = 0, hooks;
try { const v = JSON.parse(localStorage.getItem(STORE)); if (/^[a-z2-7]{32}$/.test(v?.key)) link = { key: v.key, known: !!v.known }; } catch { /* sync stays off */ }
const store = () => { try { link ? localStorage.setItem(STORE, JSON.stringify(link)) : localStorage.removeItem(STORE); } catch { /* lasts until the page closes */ } };

const Sync = globalThis.Sync = {
  available: /^https?:$/.test(location.protocol) && !window.claude && !/claude/.test(location.hostname),
  message: "",
  get key() { return link?.key; },
  /** hooks: { state(), absorb(remote) -> merged state, changed() } */
  init(h) {
    hooks = h;
    if (!this.available) return;
    addEventListener("online", () => run());
    document.addEventListener("visibilitychange", () => run());
    run();
  },
  /** A change was saved. Wait a little and send several together. */
  touch() { if (link && !timer) timer = setTimeout(run, 8000); },
  create() {
    link = { key: [...crypto.getRandomValues(new Uint8Array(32))].map((b) => "abcdefghijklmnopqrstuvwxyz234567"[b & 31]).join(""), known: false };
    store();
    return run();
  },
  async join(text) {
    const key = text.toLowerCase().replace(/[^a-z2-7]/g, "");
    if (key.length !== 32) return "That is not a sync key. It has 32 letters and digits.";
    try {
      const r = await call("GET", key);
      if (r.status === 404) return "No progress is saved for that key. Check it on the other device.";
      if (r.status !== 200) return r.message;
    } catch (e) { return e.message; }
    link = { key, known: true };
    store();
    await run();
    return "";
  },
  /** Stop on this device only. */
  leave() { link = null; clearTimeout(timer); timer = 0; store(); say(""); },
  async erase() {
    try {
      const r = await call("DELETE", link.key);
      if (r.status !== 204) return r.message;
    } catch (e) { return e.message; }
    this.leave();
    return "";
  },
};
const say = (text) => { Sync.message = text; hooks?.changed(); };

async function call(method, key, body) {
  let r;
  try {
    r = await fetch("/api/progress", { method, cache: "no-store", headers: { Authorization: `Bearer ${key}` }, body: body && JSON.stringify(body) });
  } catch { throw new Error("You seem to be offline. Your progress is safe here and will sync later."); }
  if (r.status === 204) return { status: 204 };
  if (!r.headers.get("Content-Type")?.includes("json")) throw new Error("This copy of the course has no sync server.");
  const data = await r.json();
  return { status: r.status, data, message: data.error?.message ?? "Sync did not work. It will try again." };
}

async function run() {
  clearTimeout(timer);
  timer = 0;
  if (!link) return;
  if (busy) { again = true; return; }
  busy = true;
  const mine = link;
  try {
    let done = false;
    for (let i = 0; i < 5 && !done && link === mine; i++) {
      const got = await call("GET", mine.key);
      if (link !== mine) break;
      if (got.status === 404 && mine.known) {
        link = null;
        store();
        say("The online copy was deleted, so sync is now off. Progress in this browser is unchanged.");
        return;
      }
      if (got.status !== 200 && got.status !== 404) throw new Error(got.message);
      const remote = got.status === 200 ? got.data : { version: 0, state: null };
      const merged = remote.state ? hooks.absorb(remote.state) : hooks.state();
      done = !!remote.state && same(merged, remote.state);
      if (!done) {
        const put = await call("PUT", mine.key, { version: remote.version, state: merged });
        done = put.status === 200;
        if (!done && put.status !== 409) throw new Error(put.message);
      }
      if (done && !mine.known) { mine.known = true; store(); }
    }
    if (link === mine) say(done ? `Synced at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.` : "Another device is saving too. It will try again.");
    if (!done && link) timer = setTimeout(run, 15000);
  } catch (e) {
    if (link === mine) { say(e.message); timer = setTimeout(run, 60000); }
  } finally {
    busy = false;
    if (again) { again = false; Sync.touch(); }
  }
}
}
