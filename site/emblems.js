/* One emblem per module: 5 x 4 tiles, one tile per lesson. Each picture is that module's core idea. */
{
const ART = [
  // Backend: a rack of servers
  "=i =i =i =i oy  =i =i =i =i ot  =i =i =i =i ot  =i =i =i =i oy",
  // LLMs: the causal mask, where each token sees only the ones before it
  "ty .i .i .i .i  tt ty .i .i .i  tt tt ty .i .i  tt tt tt ty .i",
  // RAG: a query and its nearest neighbours
  ".i .i ot .i .i  .i ot Ry ot .i  oi .i ot .i .i  .i .i .i oi .i",
  // Agents: the loop, with the model inside
  "ct =t =t =t dt  |t .i oy .i |t  |t .i .i .i |t  bt =t =t =t at",
  // Evals: a results grid with two failures
  "ot ot ot ot ot  ot ot ot ry ot  ot ot ot ot ot  ot ry ot ot ot",
  // System design: one request routed three ways
  ".i .i ci =i >t  =y =y si =i >t  .i .i |i .i .i  .i .i bi =i >t",
  // Security: a shield
  "si si st st st  si si oy st st  si si st st st  bi si st st at",
  // Deployment: lift-off
  ".i .i ^t .i .i  .i ci si di .i  .i si oy si .i  ct si ^y si dt",
].map((s) => s.trim().split(/\s+/));
const SHAPES = {
  s: '<path d="M-.3-.3H20.3V20.3H-.3Z"/>', t: '<path d="M2 2H18V18H2Z"/>', "=": '<path d="M-.3 4H20.3V16H-.3Z"/>', "|": '<path d="M4-.3H16V20.3H4Z"/>',
  o: '<circle cx="10" cy="10" r="7"/>', R: '<circle cx="10" cy="10" r="10"/>', ".": '<circle cx="10" cy="10" r="2.5"/>',
  r: '<path fill-rule="evenodd" d="M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14ZM10 7a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z"/>',
  a: '<path d="M0 0H20A20 20 0 0 1 0 20Z"/>', b: '<path d="M20 0V20A20 20 0 0 1 0 0Z"/>',
  c: '<path d="M20 20H0A20 20 0 0 1 20 0Z"/>', d: '<path d="M0 20V0A20 20 0 0 1 20 20Z"/>',
  "^": '<path d="M0 20L10 0L20 20Z"/>', ">": '<path d="M0 0L20 10L0 20Z"/>',
};
/** fresh: index of the tile that was just earned, or "all" when the emblem is complete. */
globalThis.emblem = (module, isDone, { fresh = -1, won = false } = {}) => {
  const done = module.lessons.filter((l) => isDone(l.id)).length;
  return `<svg class="emblem${won ? " won" : ""}" viewBox="-6 -6 112 92" role="img" aria-label="${done} of 20 tiles placed${won ? ", challenge passed" : ""}">
    <rect class="ground" x="-6" y="-6" width="112" height="92"/>${ART[module.id - 1].map(([shape, colour], i) =>
      `<g transform="translate(${(i % 5) * 20} ${Math.floor(i / 5) * 20})"><g class="tile${isDone(module.lessons[i].id) ? ` on ${colour}` : ""}${fresh === i || fresh === "all" ? " fresh" : ""}" style="--n:${fresh === "all" ? i : 0}">${SHAPES[shape]}</g></g>`).join("")}</svg>`;
};
}
