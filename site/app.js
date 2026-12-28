{
const { modules, helper } = window.COURSE;
const lessons = modules.flatMap((m) => m.lessons.map((l) => ({ ...l, module: m })));
const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const say = (text) => { $("#status").textContent = text; };

/* ---------- saved progress (this browser only) ---------- */
const KEY = "ai-engineer-course-v1";
const blank = () => ({ done: {}, quiz: {}, notes: {}, tasks: {}, last: 1, pace: 10 });
const isMap = (v) => v && typeof v === "object" && !Array.isArray(v);

function clean(raw) {
  // Used for stored and pasted data alike, so keep only known shapes.
  const s = blank();
  if (!isMap(raw)) return s;
  for (const { id } of lessons) {
    if (raw.done?.[id]) s.done[id] = 1;
    const q = raw.quiz?.[id];
    if (isMap(q) && Number.isFinite(q.box) && Number.isFinite(q.due))
      s.quiz[id] = { box: Math.min(GAPS.length, Math.max(0, Math.floor(q.box))), due: q.due };
    if (typeof raw.notes?.[id] === "string") s.notes[id] = raw.notes[id];
  }
  for (const m of modules) m.project.tasks.forEach((_, i) => { if (raw.tasks?.[`${m.id}-${i}`]) s.tasks[`${m.id}-${i}`] = 1; });
  if (lessons[raw.last - 1]) s.last = Number(raw.last);
  if (raw.pace >= 1 && raw.pace <= 160) s.pace = Math.floor(raw.pace);
  return s;
}
const GAPS = [1, 3, 7, 21, 60]; // days until a correctly answered question returns
let state, current = 1; // current: the lesson on screen
try { state = clean(JSON.parse(localStorage.getItem(KEY))); } catch { state = blank(); }
let canSave = true;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); canSave = true; } catch { canSave = false; }
  showDue();
}
const day = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
const dueLessons = () => lessons.filter((l) => state.quiz[l.id] && state.quiz[l.id].due <= day());
const showDue = () => { $("#due").textContent = dueLessons().length || ""; };
const doneIn = (m) => m.lessons.filter((l) => state.done[l.id]).length;
const tasksIn = (m) => m.project.tasks.filter((_, i) => state.tasks[`${m.id}-${i}`]).length;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function nextLesson() {
  const open = (l) => !state.done[l.id];
  return lessons.slice(state.last - 1).find(open) || lessons.find(open);
}

/* ---------- shared pieces ---------- */
function quizHtml(l) {
  // Stable shuffle, so the right answer is not always in the same place.
  const order = [[0, 1, 2], [1, 0, 2], [2, 1, 0], [1, 2, 0], [0, 2, 1], [2, 0, 1]][(l.id * 7 + (l.id >> 2)) % 6];
  return `<fieldset data-quiz="${l.id}"><legend>${l.quiz.q}</legend>${order
    .map((i) => `<button type="button" class="option" data-i="${i}">${l.quiz.options[i]}</button>`).join("")}
    <div class="why" aria-live="polite"></div></fieldset>`;
}
function answer(button, after) {
  const box = button.closest("[data-quiz]");
  const l = lessons[box.dataset.quiz - 1];
  const right = Number(button.dataset.i) === l.quiz.answer;
  for (const b of box.querySelectorAll(".option")) {
    b.disabled = true;
    if (Number(b.dataset.i) === l.quiz.answer) { b.classList.add("right"); b.insertAdjacentHTML("afterbegin", "<b>Correct</b>"); }
    else if (b === button) { b.classList.add("wrong"); b.insertAdjacentHTML("afterbegin", "<b>Your answer</b>"); }
  }
  const old = state.quiz[l.id];
  // A card only moves up when it was due, so repeating it today does not count twice.
  const level = !right ? 0 : !old ? 1 : old.due <= day() ? Math.min(GAPS.length, old.box + 1) : old.box;
  state.quiz[l.id] = { box: level, due: right && old && old.due > day() ? old.due : day() + (right ? GAPS[level - 1] : 1) };
  save();
  const wait = state.quiz[l.id].due - day();
  $(".why", box).innerHTML = `<p><strong>${right ? "Correct." : "Not quite."}</strong> ${l.quiz.why}</p>
    <p class="soft">This question returns in Review ${wait === 1 ? "tomorrow" : `in ${wait} days`}.</p>`;
  after?.(box);
}
async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; }
  catch { button.textContent = "Copy was blocked"; }
  say(button.textContent);
  setTimeout(() => { button.textContent = label; }, 1800);
}

/* ---------- views ---------- */
const views = {
  roadmap() {
    const next = nextLesson(), total = Object.keys(state.done).length;
    main.innerHTML = `<div class="intro"><div>
        <h1 tabindex="-1">From HTTP to serving your own models</h1>
        <p>160 short lessons and 8 projects you can run. ${total ? `You have finished ${total} of 160.` : "Work through them in order, or open what you need."}</p></div>
        ${next ? `<a class="button primary" href="#lesson-${next.id}">${total ? "Continue with" : "Start with"} ${esc(next.title)}</a>`
               : `<a class="button primary" href="#projects">All lessons finished. Go to projects</a>`}</div>
      <div class="map">${modules.map((m) => `<section><h2>${esc(m.title)}</h2>
        <p>${doneIn(m)} of ${m.lessons.length} finished</p>
        <ol>${m.lessons.map((l) => `<li><a href="#lesson-${l.id}" class="${state.done[l.id] ? "done" : l.id === next?.id ? "here" : ""}">${esc(l.title)}${state.done[l.id] ? '<span class="hidden"> (finished)</span>' : ""}</a></li>`).join("")}</ol>
        <a class="project" href="#project-${m.id}">Project: ${esc(m.project.title)}</a></section>`).join("")}</div>`;
    return "Roadmap";
  },

  lesson(id) {
    const l = lessons[id - 1], m = l.module;
    state.last = current = l.id;
    save();
    const isLast = l === lessons[m.id * 20 - 1];
    const forward = isLast ? { href: `#project-${m.id}`, text: "Go to the project" } : { href: `#lesson-${l.id + 1}`, text: lessons[l.id].title };
    main.innerHTML = `<div class="study">
      <aside><details ${matchMedia("(min-width:1001px)").matches ? "open" : ""}><summary>${esc(m.title)}</summary>
        <ol>${m.lessons.map((x) => `<li><a href="#lesson-${x.id}" class="${state.done[x.id] ? "done" : ""}" ${x.id === l.id ? 'aria-current="page"' : ""}>${esc(x.title)}${state.done[x.id] ? '<span class="hidden"> (finished)</span>' : ""}</a></li>`).join("")}</ol></details></aside>
      <article class="lesson">
        <p class="where">Lesson ${l.id} of 160</p>
        <h1 tabindex="-1">${esc(l.title)}</h1>
        ${l === lessons[m.id * 20 - 20] ? `<p class="lead">${m.summary}</p>` : ""}
        <div class="text">${l.body}</div>
        <section class="pitfall"><h2>Common mistake</h2><p>${l.pitfall}</p></section>
        <section class="exercise"><h2>Try it</h2><p>${l.exercise}</p></section>
        <h2>Watch</h2>
        <div class="video"><div class="frame"></div>
          <p><strong>${esc(l.video.title)}</strong><span class="soft">${esc(l.video.channel)}</span></p>
          <div class="acts">${canEmbed ? '<button type="button" data-act="play">Play here</button>' : ""}
            <a ${canEmbed ? "" : 'class="button"'} href="https://www.youtube.com/watch?v=${l.video.id}" target="_blank" rel="noopener">Open on YouTube</a>
            <a href="https://www.youtube.com/results?search_query=${l.video.search}" target="_blank" rel="noopener">Find more on this topic</a></div>
          ${l.video.broad ? `<p class="note">This video is broader than this lesson. Skim it for the part on ${esc(l.title)}, or search for a dedicated one.</p>` : ""}</div>
        <h2>Check yourself</h2>${quizHtml(l)}
        <h2><label for="notes">Your notes</label></h2>
        <textarea id="notes" data-note="${l.id}" placeholder="What would you tell a colleague about this?">${esc(state.notes[l.id] || "")}</textarea>
        <div class="next">
          ${l.id > 1 ? `<a class="button back" href="#lesson-${l.id - 1}">Previous</a>` : '<span class="back"></span>'}
          ${state.done[l.id] ? `<button type="button" data-act="undo">Mark as not finished</button><a class="button primary" href="${forward.href}">Next: ${esc(forward.text)}</a>`
            : `<a class="button" href="${forward.href}">Skip</a><button type="button" class="primary" data-act="finish" data-next="${forward.href}">Finish lesson</button>`}
        </div></article></div>`;
    return l.title;
  },

  projects() {
    main.innerHTML = `<div class="narrow"><h1 tabindex="-1">Projects</h1>
      <p class="lead">One for each module. Each has a checklist and a tested reference solution in plain Python. Try it yourself first, then compare.</p>
      <ul class="rows">${modules.map((m) => `<li><a class="row" href="#project-${m.id}"><strong>${esc(m.project.title)}</strong>
        <span class="count soft">${tasksIn(m)} of ${m.project.tasks.length}</span><span class="soft">${m.project.brief}</span></a></li>`).join("")}</ul></div>`;
    return "Projects";
  },

  project(id) {
    const m = modules[id - 1], p = m.project;
    const check = p.file.endsWith("evals.py") ? "--min-pass 0.9" : "check";
    main.innerHTML = `<article class="lesson"><p class="where">Project for ${esc(m.title)}</p>
      <h1 tabindex="-1">${esc(p.title)}</h1><p class="text">${p.brief}</p>
      <h2>Checklist</h2><ul class="tasks">${p.tasks.map((t, i) => `<li><label for="t${i}"><input type="checkbox" id="t${i}" data-task="${m.id}-${i}" ${state.tasks[`${m.id}-${i}`] ? "checked" : ""}><span>${t}</span></label></li>`).join("")}</ul>
      <h2>Run the reference solution</h2>
      <p>You need Python 3.10 or newer and no packages. It works offline with a stand-in for the model. From the repository folder:</p>
      <pre tabindex="0"><code>python3 ${p.file} ${check}</code></pre>
      ${/chatbot|rag|agent|bench/.test(p.file) ? `<p>To use a real model, set <code>LLM_BASE_URL</code>, <code>LLM_MODEL</code> and <code>LLM_API_KEY</code> for any OpenAI-compatible server, such as Ollama or vLLM.</p>` : ""}
      <details><summary>Show the reference solution</summary>
        <div class="code-head"><code>${p.file}</code><button type="button" data-act="copy-code" data-m="${m.id}">Copy code</button></div>
        <pre class="source" tabindex="0"><code>${esc(p.code)}</code></pre>
        ${p.code.includes("import llm") ? `<div class="code-head"><span>It uses <code>capstones/llm.py</code></span><button type="button" data-act="copy-helper">Copy helper</button></div>
        <pre class="source" tabindex="0"><code>${esc(helper)}</code></pre>` : ""}</details>
      <div class="next"><a class="button back" href="#projects">All projects</a>
        ${m.id < 8 ? `<a class="button primary" href="#lesson-${m.id * 20 + 1}">Next module: ${esc(modules[m.id].title)}</a>` : ""}</div></article>`;
    return p.title;
  },

  review() {
    const due = dueLessons(), asked = Object.keys(state.quiz).length;
    let body;
    if (due.length) {
      const l = due[0];
      body = `<p class="lead">${count(due.length, "question")} due today.</p>
        <p class="soft">From <a href="#lesson-${l.id}">${esc(l.title)}</a></p>${quizHtml(l)}
        <div class="actions" id="after"></div>`;
    } else {
      const soon = Math.min(...Object.values(state.quiz).map((q) => q.due)) - day();
      body = asked
        ? `<p class="lead">Nothing is due today. The next question returns ${soon === 1 ? "tomorrow" : `in ${soon} days`}.</p>`
        : `<p class="lead">Questions you answer in lessons come back here after 1, 3, 7, 21 and 60 days. A wrong answer starts again. Answer your first one to begin.</p>`;
      const next = nextLesson() || lessons[0];
      body += `<a class="button primary" href="#lesson-${next.id}">Go to ${esc(next.title)}</a>`;
    }
    main.innerHTML = `<div class="narrow"><h1 tabindex="-1">Review</h1>${body}</div>`;
    return "Review";
  },

  progress() {
    const total = Object.keys(state.done).length;
    const notes = lessons.filter((l) => state.notes[l.id]?.trim());
    main.innerHTML = `<div class="narrow"><h1 tabindex="-1">Progress</h1>
      <p class="lead">${total} of 160 lessons finished, ${count(Object.keys(state.quiz).length, "question")} answered.</p>
      <div class="bars">${modules.map((m) => `<div class="bar"><a href="#lesson-${(m.lessons.find((l) => !state.done[l.id]) || m.lessons[0]).id}">${esc(m.title)}</a>
        <div class="track"><i style="width:${(doneIn(m) / m.lessons.length) * 100}%"></i></div><span>${doneIn(m)}/20</span></div>`).join("")}</div>
      <section class="block"><h2>Your pace</h2><div class="pace"><label for="pace">Lessons per week<input id="pace" type="number" min="1" max="160" value="${state.pace}"></label><p id="finish" aria-live="polite"></p></div></section>
      <section class="block"><h2>Your notes</h2>${notes.length ? notes.map((l) => `<h3><a href="#lesson-${l.id}">${esc(l.title)}</a></h3><p class="saved-note">${esc(state.notes[l.id])}</p>`).join("") : '<p class="soft">Notes you write in lessons are collected here.</p>'}</section>
      <section class="block"><h2>Backup</h2>
        <p>Progress is saved in this browser only. Copy it to keep a backup or to move to another device.</p>
        ${canSave ? "" : "<p><strong>This browser is blocking storage, so progress will be lost when you close the page.</strong></p>"}
        <button type="button" data-act="backup">Copy backup</button>
        <details><summary>Restore from a backup</summary><label for="restore">Paste the backup text. It replaces the progress in this browser.</label>
          <textarea id="restore"></textarea><div class="actions"><button type="button" data-act="restore">Restore</button></div><p id="restored" role="status"></p></details>
        <details><summary>Start over</summary><p>This deletes finished lessons, answers, notes and checklists in this browser.</p>
          <button type="button" data-act="reset">Delete my progress</button></details></section></div>`;
    showPace();
    return "Progress";
  },
};
function showPace() {
  const left = 160 - Object.keys(state.done).length, weeks = Math.ceil(left / state.pace);
  const end = new Date();
  end.setDate(end.getDate() + weeks * 7);
  $("#finish").textContent = left
    ? `${count(weeks, "week")} to go. You would finish around ${end.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}, plus time for projects.`
    : "You have finished every lesson.";
}

/* YouTube refuses to play inside local files and sandboxed viewers, so offer a link there. */
const canEmbed = /^https?:$/.test(location.protocol) && !window.claude && !/claude/.test(location.hostname);

/* ---------- routing ---------- */
function route(first) {
  const [, name, id] = location.hash.match(/^#([a-z]+)(?:-(\d+))?$/) || [];
  if (name === "main") return;
  const limit = { lesson: 160, project: 8 }[name];
  const known = limit ? id >= 1 && id <= limit : views[name] && !id;
  const view = known ? name : "roadmap";
  document.title = `${views[view](Number(id))} | Complete AI Engineer`;
  const tab = { lesson: "roadmap", project: "projects" }[view] || view;
  for (const a of document.querySelectorAll(".top nav a")) a.hash === `#${tab}` ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
  closeSearch();
  if (first !== true) { scrollTo(0, 0); $("h1", main)?.focus({ preventScroll: true }); }
}
addEventListener("hashchange", route);

/* ---------- events ---------- */
const actions = {
  play(b) {
    const l = lessons[current - 1];
    $(".frame").innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${l.video.id}?autoplay=1" title="${esc(l.video.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    b.remove();
  },
  finish(b) { state.done[current] = 1; save(); say("Lesson finished"); location.hash = b.dataset.next; },
  undo() { delete state.done[current]; save(); route(); },
  "copy-code": (b) => copy(modules[b.dataset.m - 1].project.code, b),
  "copy-helper": (b) => copy(helper, b),
  backup: (b) => copy(JSON.stringify(state), b),
  restore() {
    let raw;
    try { raw = JSON.parse($("#restore").value); } catch { /* handled below */ }
    if (!isMap(raw) || !isMap(raw.done)) { $("#restored").textContent = "That is not a backup from this course. Nothing was changed."; return; }
    state = clean(raw);
    save(); route(); say("Progress restored");
  },
  reset() { state = blank(); save(); route(); say("Progress deleted"); },
  "next-card": () => route(),
};
main.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.classList.contains("option")) {
    answer(b, () => {
      const after = $("#after");
      if (after) { after.innerHTML = `<button type="button" class="primary" data-act="next-card">${dueLessons().length ? "Next question" : "Finish review"}</button>`; $("button", after).focus(); }
    });
  } else actions[b.dataset.act]?.(b);
});
main.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.note) { if (t.value) state.notes[t.dataset.note] = t.value; else delete state.notes[t.dataset.note]; save(); }
  if (t.dataset.task) { if (t.checked) state.tasks[t.dataset.task] = 1; else delete state.tasks[t.dataset.task]; save(); }
  if (t.id === "pace" && t.value >= 1 && t.value <= 160) { state.pace = Math.floor(t.value); save(); showPace(); }
});
// Another tab saved: take its version, so two open tabs do not overwrite each other.
addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  try { state = clean(JSON.parse(e.newValue)); } catch { return; }
  showDue();
});

/* ---------- search ---------- */
const box = $("#search"), results = $("#results");
const plain = lessons.map((l) => {
  const d = new DOMParser().parseFromString(l.body, "text/html");
  return { l, title: l.title.toLowerCase(), text: d.body.textContent.toLowerCase() };
});
function closeSearch() { results.hidden = true; }
function search() {
  const terms = box.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return closeSearch();
  const found = plain.map((p) => {
    let score = 0;
    for (const t of terms) {
      const s = p.title.startsWith(t) ? 4 : p.title.includes(t) ? 3 : p.text.includes(t) ? 1 : 0;
      if (!s) return null;
      score += s;
    }
    return { l: p.l, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 12);
  results.innerHTML = found.length
    ? found.map(({ l }) => `<a href="#lesson-${l.id}">${esc(l.title)}<span>${esc(l.module.title)}</span></a>`).join("")
    : `<p>No lesson mentions “${esc(box.value)}”.</p>`;
  results.hidden = false;
}
box.addEventListener("input", search);
box.addEventListener("focus", search);
results.addEventListener("click", (e) => { if (e.target.closest("a")) { box.value = ""; closeSearch(); } });
$(".search").addEventListener("keydown", (e) => {
  const links = [...results.querySelectorAll("a")], i = links.indexOf(document.activeElement);
  if (e.key === "Escape") { closeSearch(); box.blur(); }
  if (e.key === "Enter" && document.activeElement === box && links[0] && !results.hidden) links[0].click();
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && links.length && !results.hidden) {
    e.preventDefault();
    (links[i + (e.key === "ArrowDown" ? 1 : -1)] || box).focus();
  }
});
document.addEventListener("click", (e) => { if (!e.target.closest(".search")) closeSearch(); });
$("#skip").addEventListener("click", (e) => { e.preventDefault(); main.focus(); });

showDue();
route(true);
}
