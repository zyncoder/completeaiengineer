import test from "node:test";
import assert from "node:assert/strict";
import "../site/state.js";
const P = globalThis.Progress;

test("reads progress saved by the first version", () => {
  const s = P.clean({ done: { 1: 1, 999: 1 }, quiz: { 2: { box: 3, due: 100 } }, notes: { 1: "hi" }, tasks: { "1-0": 1 }, last: 7, pace: 5 });
  assert.deepEqual(s.done, { 1: 1 });
  assert.equal(s.quiz[2].best, 3);
  assert.equal(P.pref(s, "last"), 7);
});
test("rejects junk", () => {
  for (const junk of [null, [], "x", { done: 5, t: 3 }, { notes: { 1: {} }, t: { "constructor.1": 5, "done.x": 5 } }]) {
    const s = P.clean(junk);
    assert.equal(P.xp(s), 0);
    assert.deepEqual(s.t, {});
  }
});
test("two devices keep each other's work, whichever merges first", () => {
  const a = P.blank(), b = P.blank();
  P.set(a, "done", 1, 1, 100); P.set(b, "done", 2, 1, 200);
  P.set(a, "notes", 5, "old", 100); P.set(b, "notes", 5, "new", 300);
  P.set(a, "quiz", 3, { box: 5, due: 9, best: 5 }, 100); P.set(b, "quiz", 3, { box: 0, due: 2, best: 0 }, 200);
  assert.deepEqual(P.merge(a, b), P.merge(b, a));
  const m = P.merge(a, b);
  assert.deepEqual(m.done, { 1: 1, 2: 1 });
  assert.equal(m.notes[5], "new");
  assert.deepEqual(m.quiz[3], { box: 0, due: 2, best: 5 });
  assert.deepEqual(P.merge(m, a), m, "merging again changes nothing");
});
test("deletions and replacements survive a merge", () => {
  const a = P.blank();
  P.set(a, "done", 1, 1, 100);
  const b = P.clean(JSON.parse(JSON.stringify(a)));
  P.set(a, "done", 1, undefined, 200);
  assert.deepEqual(P.merge(a, b).done, {});
  P.replace(b, P.blank(), 300);
  P.set(a, "done", 4, 1, 250);
  assert.deepEqual(P.merge(P.clean(b), a).done, { 4: 1 });
});
test("a wrong answer never takes XP away", () => {
  const s = P.blank();
  P.set(s, "quiz", 1, { box: 2, due: 5, best: 2 });
  const before = P.xp(s);
  P.set(s, "quiz", 1, { box: 0, due: 5, best: 2 });
  assert.equal(P.xp(s), before);
});
test("levels and streaks", () => {
  assert.deepEqual([0, 49, 50, 149, 150].map((x) => P.level(x).n), [1, 1, 2, 2, 3]);
  assert.equal(P.level(60).into, 10);
  const s = P.blank();
  s.days = { 20000: 1, 20001: 1, 20003: 1 };
  assert.equal(P.streak(s, 20001), 2);
  assert.equal(P.streak(s, 20002), 2, "today still counts as open");
  assert.equal(P.streak(s, 20003), 1);
  assert.equal(P.streak(s, 20005), 0);
});
test("a saved video position belongs to one video", () => {
  const a = P.clean({ video: { 1: { at: 90, sec: 80, v: "abcdefghijk" }, 2: { at: 5, sec: 5, v: ["<b>"] } } }), b = P.blank();
  assert.deepEqual(a.video, { 1: { at: 90, sec: 80, v: "abcdefghijk" }, 2: { at: 5, sec: 5 } });
  P.set(b, "video", 1, { at: 3, sec: 3, v: "ABCDEFGHIJK" }, 500);
  assert.deepEqual(P.merge(a, b).video[1], { at: 3, sec: 3, v: "ABCDEFGHIJK" }, "time from the old video does not count for the new one");
});
