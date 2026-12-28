/* Saved progress and everything worked out from it. No page code here, so tests/ can load it.
   Each entry has a change time in state.t, which lets two devices merge without losing work.
   XP, level and streak are always calculated, never stored, so merging cannot count twice. */
{
const KEY = "ai-engineer-course-v1";
const GAPS = [1, 3, 7, 21, 60]; // days until a correctly answered question returns
const XP = { done: 10, seen: 5, quiz: 3, tasks: 10, challenge: 5 };
const PASS = 8; // right answers out of 10 needed to pass a module challenge
const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const int = (v, lo, hi) => (num(v, lo, hi) === null ? null : Math.floor(num(v, lo, hi)));
const flag = (v) => (v ? 1 : null);
const lessonId = (k) => /^\d+$/.test(k) && k >= 1 && k <= 160;

// Each kind: which ids are allowed, how to read a value (null = drop it), how to join two values.
const KINDS = {
  done: { id: lessonId, read: flag },
  seen: { id: lessonId, read: flag },
  notes: { id: lessonId, read: (v) => (typeof v === "string" && v ? v.slice(0, 20000) : null) },
  tasks: { id: (k) => /^[1-8]-\d$/.test(k), read: flag },
  days: { id: (k) => /^\d{5}$/.test(k), read: flag },
  quiz: {
    id: lessonId,
    read(v) {
      const box = int(v?.box, 0, GAPS.length), due = int(v?.due, 0, 99999);
      return box === null || due === null ? null : { box, due, best: Math.max(box, int(v.best, 0, GAPS.length) || 0) };
    },
    join: (a, b) => ({ ...a, best: Math.max(a.best, b.best) }),
  },
  video: {
    id: lessonId,
    // v is the video the position belongs to, because a lesson's video can be replaced
    read: (v) => (isMap(v) ? { at: int(v.at, 0, 1e6) || 0, sec: int(v.sec, 0, 1e6) || 0, ...(typeof v.v === "string" && /^[\w-]{11}$/.test(v.v) ? { v: v.v } : {}) } : null),
    join: (a, b) => (a.v === b.v ? { ...a, sec: Math.max(a.sec, b.sec) } : a),
  },
  challenge: { id: (k) => /^[1-8]$/.test(k), read: (v) => int(v, 0, 10), join: Math.max },
  pref: {
    id: (k) => ["last", "pace", "goal"].includes(k),
    read: (v) => int(v, 1, 160),
  },
};
const DEFAULTS = { last: 1, pace: 10, goal: 3 };

function blank() {
  return { ...Object.fromEntries(Object.keys(KINDS).map((k) => [k, {}])), t: {} };
}

/** Accept only known shapes. Used for storage, pasted backups and synced data alike. */
function clean(raw, now = Date.now()) {
  const s = blank();
  if (!isMap(raw)) return s;
  const src = { ...raw, pref: isMap(raw.pref) ? raw.pref : { last: raw.last, pace: raw.pace } }; // first version kept these at the top
  for (const [kind, def] of Object.entries(KINDS)) {
    if (!isMap(src[kind])) continue;
    for (const [id, v] of Object.entries(src[kind])) {
      const value = def.id(id) ? def.read(v) : null;
      if (value === null) continue;
      s[kind][id] = value;
      s.t[`${kind}.${id}`] = 1;
    }
  }
  if (isMap(raw.t)) for (const [key, at] of Object.entries(raw.t)) {
    const [kind, id] = key.split(".");
    if (Object.hasOwn(KINDS, kind) && KINDS[kind].id(id) && at > 0) s.t[key] = int(at, 1, now); // includes deletions
  }
  return s;
}

/** Newest change wins for each entry. A deletion is a time without a value. */
function merge(a, b) {
  const out = blank();
  for (const key of new Set([...Object.keys(a.t), ...Object.keys(b.t)])) {
    const [kind, id] = key.split("."), ta = a.t[key] || 0, tb = b.t[key] || 0;
    const [win, lose] = ta >= tb ? [a, b] : [b, a];
    let v = win[kind][id];
    const other = lose[kind][id];
    if (v === undefined && ta === tb) v = other;
    if (v !== undefined && other !== undefined && KINDS[kind].join) v = KINDS[kind].join(v, other);
    if (v !== undefined) out[kind][id] = v;
    out.t[key] = Math.max(ta, tb);
  }
  return out;
}

function set(s, kind, id, value, now = Date.now()) {
  if (value === undefined) delete s[kind][id]; else s[kind][id] = value;
  s.t[`${kind}.${id}`] = Math.max(now, (s.t[`${kind}.${id}`] || 0) + 1);
}

/** Make s equal to next, recorded as fresh changes so that it also wins on other devices. */
function replace(s, next, now = Date.now()) {
  for (const key of new Set([...Object.keys(s.t), ...Object.keys(next.t)])) {
    const [kind, id] = key.split(".");
    set(s, kind, id, next[kind][id], now);
  }
}

const dayOf = (ms) => { const d = new Date(ms); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
const size = (o) => Object.keys(o).length;
const pref = (s, k) => s.pref[k] ?? DEFAULTS[k];

function xp(s) {
  return size(s.done) * XP.done + size(s.seen) * XP.seen + size(s.tasks) * XP.tasks
    + Object.values(s.quiz).reduce((n, q) => n + q.best * XP.quiz, 0)
    + Object.values(s.challenge).reduce((n, c) => n + c * XP.challenge, 0);
}
/** Level n starts at 25 x n x (n - 1) XP: 0, 50, 150, 300, 500 ... */
function level(points) {
  let n = 1;
  while (25 * (n + 1) * n <= points) n++;
  const from = 25 * n * (n - 1), to = 25 * (n + 1) * n;
  return { n, into: points - from, need: to - from };
}
/** Steps today: lessons finished, videos watched, questions answered, project tasks ticked. */
function stepsOn(s, day) {
  let n = 0;
  for (const kind of ["done", "seen", "quiz", "tasks"])
    for (const id of Object.keys(s[kind])) if (dayOf(s.t[`${kind}.${id}`]) === day) n++;
  return n;
}
function streak(s, today) {
  let day = s.days[today] ? today : today - 1, n = 0;
  while (s.days[day--]) n++;
  return n;
}

globalThis.Progress = { KEY, GAPS, XP, PASS, blank, clean, merge, set, replace, xp, level, stepsOn, streak, pref, dayOf, size };
}
