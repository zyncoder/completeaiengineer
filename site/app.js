{
const { modules, helper } = window.COURSE;
const lessons = modules.flatMap((m) => m.lessons.map((l) => ({ ...l, module: m })));
const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const say = (text) => { $("#status").textContent = text; };

/* ---------- progress (rules are in state.js) ---------- */
const P = Progress;
let state, current = 1, playing = null; // current: the lesson on screen
let canSave = true;
const readStore = (text) => { try { return P.clean(JSON.parse(text)); } catch { return P.blank(); } };
try { state = readStore(localStorage.getItem(P.KEY)); } catch { state = P.blank(); }
function save() {
  try { localStorage.setItem(P.KEY, JSON.stringify(state)); canSave = true; } catch { canSave = false; }
  showDue();
  Sync.touch();
}
const today = () => P.dayOf(Date.now());
/** Learning actions also mark today as active, which is what streaks count. */
function earn(kind, id, value = 1) {
  P.set(state, kind, id, value);
  if (!state.days[today()]) P.set(state, "days", String(today()), 1);
  save();
}
const isDone = (id) => !!state.done[id];
const dueLessons = () => lessons.filter((l) => state.quiz[l.id] && state.quiz[l.id].due <= today());
const showDue = () => { $("#due").textContent = dueLessons().length || ""; };
const doneIn = (m) => m.lessons.filter((l) => isDone(l.id)).length;
const tasksIn = (m) => m.project.tasks.filter((_, i) => state.tasks[`${m.id}-${i}`]).length;
const won = (m) => (state.challenge[m.id] || 0) >= P.PASS;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function nextLesson() {
  const open = (l) => !isDone(l.id);
  return lessons.slice(P.pref(state, "last") - 1).find(open) || lessons.find(open);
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
  const old = state.quiz[l.id], day = today();
  // A card only moves up when it was due, so repeating it today does not count twice.
  const level = !right ? 0 : !old ? 1 : old.due <= day ? Math.min(P.GAPS.length, old.box + 1) : old.box;
  const due = right && old && old.due > day ? old.due : day + (right ? P.GAPS[level - 1] : 1);
  const best = Math.max(level, old?.best || 0), gained = (best - (old?.best || 0)) * P.XP.quiz;
  earn("quiz", l.id, { box: level, due, best });
  const wait = due - day;
  $(".why", box).innerHTML = `<p><strong>${right ? "Correct." : "Not quite."}${gained ? ` <span class="xp">+${gained} XP</span>` : ""}</strong> ${l.quiz.why}</p>
    <p class="soft">This question returns in Review ${wait === 1 ? "tomorrow" : `in ${wait} days`}.</p>`;
  after?.(box, right);
}
async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; }
  catch { button.textContent = "Copy was blocked"; }
  say(button.textContent);
  setTimeout(() => { button.textContent = label; }, 1800);
}

const steps = () => { const n = P.stepsOn(state, today()), goal = P.pref(state, "goal"); return { n, goal, text: n >= goal ? `Daily goal reached: ${count(n, "step")} today` : `${n} of ${count(goal, "step")} today` }; };
const slots = (n, goal) => `<span class="slots" aria-hidden="true">${Array.from({ length: Math.min(goal, 12) }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</span>`;
function todayHtml() {
  const s = steps(), run = P.streak(state, today()), lv = P.level(P.xp(state)), d = today();
  const week = Array.from({ length: 7 }, (_, i) => d - 6 + i);
  const name = (day) => new Date(day * 864e5).toLocaleDateString(undefined, { weekday: "narrow", timeZone: "UTC" });
  return `<section class="today" aria-label="Today">
    <div><strong>${s.text}</strong>${slots(s.n, s.goal)}</div>
    <div><strong>${run ? `${run}-day streak${state.days[d] ? "" : ". Do one step to keep it"}` : "Start a streak today"}</strong>
      <span class="week" aria-hidden="true">${week.map((w) => `<i class="${state.days[w] ? "on" : ""}">${name(w)}</i>`).join("")}</span></div>
    <div><strong>Level ${lv.n}</strong><span class="track"><i style="transform:scaleX(${lv.into / lv.need})"></i></span><span class="soft">${lv.need - lv.into} XP to level ${lv.n + 1}</span></div>
    ${P.xp(state) ? "" : `<p>A step is a lesson finished, a video watched, a question answered or a project task ticked. Each finished lesson places one tile in its module's emblem.</p>`}</section>`;
}
const icon = { play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>', close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' };

/** The saved position, unless the lesson has a different video now. */
const savedVideo = (l) => (state.video[l.id]?.v === l.video.id ? state.video[l.id] : null);
const linksHtml = (l) => `<ul class="links">${l.links.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a><span>${x.source === "arXiv" ? "Research paper on arXiv" : esc(x.source)}</span></li>`).join("")}</ul>`;
function videoHtml(l) {
  const v = l.video, saved = savedVideo(l), watch = `https://www.youtube.com/watch?v=${v.id}`;
  const poster = `<span class="cover">${canEmbed ? `<img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="">` : ""}</span>
      <span class="label"><span class="go">${icon.play}</span><span><strong>${esc(v.title)}</strong><span>${esc(v.channel)}, ${v.minutes} min</span></span></span>`;
  return `<section class="video" aria-label="Video">
    <div class="slot"><div class="stage"><div class="screen">${canEmbed
      ? `<button type="button" class="poster" data-act="play">${poster}</button>` : `<a class="poster" href="${watch}" target="_blank" rel="noopener">${poster}</a>`}</div>
      <button type="button" class="undock" aria-label="Pause and close the small player">${icon.close}</button></div></div>
    <p id="video-status" role="status">${videoStatus(l, saved)}</p>
    <div class="acts">${canEmbed ? `<button type="button" id="stamp" data-act="stamp" disabled>Note this moment</button>` : ""}
      <a href="${watch}" target="_blank" rel="noopener">Open on YouTube</a>
      <a href="https://www.youtube.com/results?search_query=${v.search}" target="_blank" rel="noopener">Find more on this topic</a></div></section>`;
}
function videoStatus(l, saved) {
  if (!canEmbed) return "Opens on YouTube in a new tab.";
  const resume = saved?.at > 5 ? `Continues at ${Player.clock(saved.at)}. ` : "";
  return resume + (state.seen[l.id] ? "Watched." : `Watch most of it, or 10 minutes of a long one, for ${P.XP.seen} XP.`);
}
/** Times such as [12:34] in the notes become buttons that jump the video there. */
function momentsHtml(text) {
  const found = [...text.matchAll(/\[(?:(\d+):)?(\d{1,2}):(\d{2})\]([^\n[]*)/g)].slice(0, 40);
  return found.length && canEmbed ? `<p>Jump to</p>${found.map((m) => {
    const at = (m[1] || 0) * 3600 + m[2] * 60 + Number(m[3]);
    return `<button type="button" data-act="jump" data-at="${at}">${Player.clock(at)}${m[4].trim() ? ` ${esc(m[4].trim().slice(0, 40))}` : ""}</button>`;
  }).join("")}` : "";
}
function finishedHtml(l, levelUp) {
  const m = l.module, n = doneIn(m), s = steps(), full = n === m.lessons.length;
  return `<div class="placed">${emblem(m, isDone, { fresh: full ? "all" : (l.id - 1) % 20, won: won(m) })}
    <div><h2>${full ? `${esc(m.title)} emblem complete` : `Tile ${n} of 20 placed`} <span class="xp">+${P.XP.done} XP</span></h2>
      <p>${levelUp ? `You reached level ${levelUp}. ` : ""}${s.text}.</p>${slots(s.n, s.goal)}
      <div class="actions"><a class="button primary" href="${forward(l).href}">Next: ${esc(forward(l).text)}</a>${full && !won(m) ? `<a class="button" href="#challenge-${m.id}">Take the challenge</a>` : ""}
        <button type="button" data-act="undo">Mark as not finished</button></div></div></div>`;
}
const forward = (l) => (l.id === l.module.id * 20 ? { href: `#project-${l.module.id}`, text: "the module project" } : { href: `#lesson-${l.id + 1}`, text: lessons[l.id].title });

/* ---------- views ---------- */
const views = {
  roadmap() {
    const next = nextLesson(), total = P.size(state.done);
    main.innerHTML = `<div class="intro"><div>
        <h1 tabindex="-1">From HTTP to serving your own models</h1>
        <p>160 short lessons and 8 projects you can run. ${total ? `You have finished ${total} of 160.` : "Work through them in order, or open what you need."}</p></div>
        ${next ? `<a class="button primary" href="#lesson-${next.id}">${total ? "Continue with" : "Start with"} ${esc(next.title)}</a>`
               : `<a class="button primary" href="#projects">All lessons finished. Go to projects</a>`}</div>
      ${todayHtml()}
      <div class="map">${modules.map((m) => `<section>${emblem(m, isDone, { won: won(m) })}<h2>${esc(m.title)}</h2>
        <p>${doneIn(m)} of ${m.lessons.length} tiles</p>
        <ol>${m.lessons.map((l) => `<li><a href="#lesson-${l.id}" class="${isDone(l.id) ? "done" : l.id === next?.id ? "here" : ""}">${esc(l.title)}${isDone(l.id) ? '<span class="hidden"> (finished)</span>' : ""}</a></li>`).join("")}</ol>
        <a class="project" href="#project-${m.id}">Project: ${esc(m.project.title)}</a>
        <a class="project" href="#challenge-${m.id}">Challenge: ${state.challenge[m.id] ? `best ${state.challenge[m.id]} of 10` : "10 questions"}</a></section>`).join("")}</div>`;
    return "Roadmap";
  },

  lesson(id) {
    const l = lessons[id - 1], m = l.module, next = forward(l);
    current = l.id;
    if (P.pref(state, "last") !== l.id) { P.set(state, "pref", "last", l.id); save(); }
    main.innerHTML = `<div class="study">
      <aside><details ${matchMedia("(min-width:1001px)").matches ? "open" : ""}><summary>${esc(m.title)}</summary>
        ${emblem(m, isDone, { won: won(m) })}
        <ol>${m.lessons.map((x) => `<li><a href="#lesson-${x.id}" class="${isDone(x.id) ? "done" : ""}" ${x.id === l.id ? 'aria-current="page"' : ""}>${esc(x.title)}${isDone(x.id) ? '<span class="hidden"> (finished)</span>' : ""}</a></li>`).join("")}</ol></details></aside>
      <article class="lesson">
        <p class="where">Lesson ${l.id} of 160</p>
        <h1 tabindex="-1">${esc(l.title)}</h1>
        ${videoHtml(l)}
        ${l === lessons[m.id * 20 - 20] ? `<p class="lead">${m.summary}</p>` : ""}
        <section class="simple"><h2>Explain it like I'm 10</h2><p>${l.simple}</p></section>
        <div class="text">${l.body}</div>
        <section class="pitfall"><h2>Common mistake</h2><p>${l.pitfall}</p></section>
        <section class="exercise"><h2>Try it</h2><p>${l.exercise}</p></section>
        <h2>Check yourself</h2>${quizHtml(l)}
        <h2>Read more</h2>${linksHtml(l)}
        <h2><label for="notes">Your notes</label></h2>
        <textarea id="notes" data-note="${l.id}" placeholder="What would you tell a colleague about this?">${esc(state.notes[l.id] || "")}</textarea>
        <div id="moments">${momentsHtml(state.notes[l.id] || "")}</div>
        <div class="next">
          ${l.id > 1 ? `<a class="button back" href="#lesson-${l.id - 1}">Previous</a>` : '<span class="back"></span>'}
          ${isDone(l.id) ? `<button type="button" data-act="undo">Mark as not finished</button><a class="button primary" href="${next.href}">Next: ${esc(next.text)}</a>`
            : `<a class="button" href="${next.href}">Skip</a><button type="button" class="primary" data-act="finish">Finish lesson</button>`}
        </div></article></div>`;
    if (canEmbed) playing = Player.mount($(".slot"), l.video, savedVideo(l) || { at: 0, sec: 0 }, {
      save(at, sec) { P.set(state, "video", l.id, { at, sec, v: l.video.id }); save(); },
      seen() {
        if (state.seen[l.id]) return;
        earn("seen", l.id);
        $("#video-status").innerHTML = `Watched. <span class="xp">+${P.XP.seen} XP</span>`;
      },
      state() { $("#stamp").disabled = false; },
      fail() { $("#video-status").innerHTML = `This video did not load here. <a href="https://www.youtube.com/watch?v=${l.video.id}" target="_blank" rel="noopener">Watch it on YouTube</a> or press play to try again.`; },
    });
    return l.title;
  },

  challenge(id) {
    const m = modules[id - 1];
    if (challenge?.m !== m) {
      const pool = [...m.lessons];
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      challenge = { m, picks: pool.slice(0, 10), at: 0, right: 0 };
    }
    const c = challenge, best = state.challenge[id] || 0;
    if (c.at < 10) {
      main.innerHTML = `<div class="narrow"><h1 tabindex="-1">${esc(m.title)} challenge</h1>
        <p class="lead">${c.at ? `Question ${c.at + 1} of 10, ${c.right} right so far.` : `Ten questions from this module. Get ${P.PASS} right to turn the emblem gold.${best ? ` Your best is ${best}.` : ""}`}</p>
        ${quizHtml(c.picks[c.at])}<div class="actions" id="after"></div></div>`;
    } else {
      const passed = c.right >= P.PASS, gained = Math.max(0, c.right - best) * P.XP.challenge;
      if (c.right > best) earn("challenge", id, c.right);
      challenge = null;
      main.innerHTML = `<div class="narrow"><h1 tabindex="-1">${c.right} of 10 right</h1>
        <div class="placed">${emblem(m, isDone, { fresh: passed ? "all" : -1, won: won(m) })}<div>
        <h2>${passed ? `${esc(m.title)} challenge passed` : `${P.PASS} are needed to pass`} ${gained ? `<span class="xp">+${gained} XP</span>` : ""}</h2>
        <p>${passed ? "The emblem has a gold ground now." : "The questions you missed come back in Review tomorrow. You can try again whenever you like."}</p>
        <div class="actions">${passed ? `<a class="button primary" href="#roadmap">Back to the roadmap</a>${c.right < 10 ? `<button type="button" data-act="again">Try for a better score</button>` : ""}` : `<button type="button" class="primary" data-act="again">Try again</button><a class="button" href="#roadmap">Back to the roadmap</a>`}</div></div></div></div>`;
    }
    return `${m.title} challenge`;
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
    const due = dueLessons(), asked = P.size(state.quiz);
    let body;
    if (due.length) {
      const l = due[0];
      body = `<p class="lead">${count(due.length, "question")} due today.</p>
        <p class="soft">From <a href="#lesson-${l.id}">${esc(l.title)}</a></p>${quizHtml(l)}
        <div class="actions" id="after"></div>`;
    } else {
      const soon = Math.min(...Object.values(state.quiz).map((q) => q.due)) - today();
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
    const total = P.size(state.done), points = P.xp(state);
    const notes = lessons.filter((l) => state.notes[l.id]?.trim());
    main.innerHTML = `<div><h1 tabindex="-1">Progress</h1>
      <p class="lead">${points} XP from ${count(total, "lesson")}, ${count(P.size(state.seen), "video")}, ${count(P.size(state.quiz), "question")} and ${count(P.size(state.tasks), "project task")}.</p>
      ${todayHtml()}
      <section class="block"><h2>Your emblems</h2><ul class="case">${modules.map((m) => `<li>${emblem(m, isDone, { won: won(m) })}
        <a href="#lesson-${(m.lessons.find((l) => !isDone(l.id)) || m.lessons[0]).id}">${esc(m.title)}</a>
        <span class="soft">${doneIn(m)} of 20 tiles</span>
        <span class="soft">Project: ${tasksIn(m)} of ${count(m.project.tasks.length, "task")}</span>
        <a href="#challenge-${m.id}">${state.challenge[m.id] ? `Challenge: best ${state.challenge[m.id]} of 10` : "Take the challenge"}</a></li>`).join("")}</ul></section>
      <div class="narrow">
      <section class="block"><h2>Your pace</h2><div class="pace"><label for="goal">Steps per day<input id="goal" type="number" min="1" max="12" value="${P.pref(state, "goal")}"></label>
        <label for="pace">Lessons per week<input id="pace" type="number" min="1" max="160" value="${P.pref(state, "pace")}"></label><p id="finish" aria-live="polite"></p></div></section>
      <section class="block" id="sync"></section>
      <section class="block"><h2>Your notes</h2>${notes.length ? notes.map((l) => `<h3><a href="#lesson-${l.id}">${esc(l.title)}</a></h3><p class="saved-note">${esc(state.notes[l.id])}</p>`).join("") : '<p class="soft">Notes you write in lessons are collected here.</p>'}</section>
      <section class="block"><h2>Backup</h2>
        <p>Progress is saved in this browser. A backup is a piece of text you can keep anywhere.</p>
        ${canSave ? "" : "<p><strong>This browser is blocking storage, so progress will be lost when you close the page.</strong></p>"}
        <button type="button" data-act="backup">Copy backup</button>
        <details><summary>Restore from a backup</summary><label for="restore">Paste the backup text. It replaces your progress here and on synced devices.</label>
          <textarea id="restore"></textarea><div class="actions"><button type="button" data-act="restore">Restore</button></div><p id="restored" role="status"></p></details>
        <details><summary>Start over</summary><p>This deletes finished lessons, answers, notes, XP and checklists here and on synced devices.</p>
          <button type="button" data-act="reset">Delete my progress</button></details></section></div></div>`;
    showPace();
    showSync();
    return "Progress";
  },
};
let challenge = null;
function showPace() {
  const left = 160 - P.size(state.done), weeks = Math.ceil(left / P.pref(state, "pace"));
  const end = new Date();
  end.setDate(end.getDate() + weeks * 7);
  $("#finish").textContent = left
    ? `${count(weeks, "week")} to go. You would finish around ${end.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}, plus time for projects.`
    : "You have finished every lesson.";
}
function showSync(problem = "") {
  const el = $("#sync");
  if (!el || !Sync.available) return;
  const note = `<p id="sync-status" role="status">${esc(problem || Sync.message)}</p>`;
  el.innerHTML = Sync.key
    ? `<h2>Sync between devices</h2><p>Sync is on. Enter this key on another device to continue there. Anyone who has it can read and change your progress and notes, so keep it private.</p>
      <label for="sync-key">Your sync key</label><input id="sync-key" readonly value="${Sync.key.match(/.{4}/g).join(" ")}">
      <div class="actions"><button type="button" data-act="sync-copy">Copy key</button><button type="button" data-act="sync-leave">Turn off on this device</button><button type="button" data-act="sync-erase">Delete the online copy</button></div>${note}`
    : `<h2>Sync between devices</h2><p>Stores your progress and notes online under a random key. There is no account, and no name or email.</p>
      <button type="button" class="primary" data-act="sync-on">Turn on sync</button>
      <details><summary>I have a key from another device</summary><label for="sync-join">Sync key</label><input id="sync-join" autocomplete="off" spellcheck="false">
        <div class="actions"><button type="button" data-act="sync-join">Connect</button></div></details>${note}`;
}

/* YouTube refuses to play inside local files and sandboxed viewers, so offer a link there. */
const canEmbed = /^https?:$/.test(location.protocol) && !window.claude && !/claude/.test(location.hostname);

/* ---------- routing ---------- */
function route(first) {
  const [, name, id] = location.hash.match(/^#([a-z]+)(?:-(\d+))?$/) || [];
  if (name === "main") return;
  const limit = { lesson: 160, project: 8, challenge: 8 }[name];
  const known = limit ? id >= 1 && id <= limit : views[name] && !id;
  const view = known ? name : "roadmap";
  Player.stop();
  playing = null;
  if (view !== "challenge") challenge = null;
  document.title = `${views[view](Number(id))} | Complete AI Engineer`;
  const tab = { lesson: "roadmap", project: "projects", challenge: "roadmap" }[view] || view;
  for (const a of document.querySelectorAll(".top nav a")) a.hash === `#${tab}` ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
  closeSearch();
  if (first !== true) { scrollTo(0, 0); $("h1", main)?.focus({ preventScroll: true }); }
}
addEventListener("hashchange", route);

/* ---------- events ---------- */
const actions = {
  play: () => playing?.play(),
  jump(b) {
    $(".slot").scrollIntoView({ block: "center" });
    playing?.play(Number(b.dataset.at));
  },
  stamp() {
    const box = $("#notes"), line = `[${Player.clock(playing.time())}] `;
    box.value = box.value.trim() ? `${box.value.trimEnd()}\n${line}` : line;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  },
  finish(b) {
    const before = P.level(P.xp(state)).n;
    earn("done", current);
    const after = P.level(P.xp(state)).n, l = lessons[current - 1];
    b.closest(".next").outerHTML = finishedHtml(l, after > before && after);
    $(`aside a[href="#lesson-${current}"]`)?.classList.add("done");
    $("aside .emblem").outerHTML = emblem(l.module, isDone, { won: won(l.module) });
    $(".placed .primary").focus({ preventScroll: true });
    $(".placed").scrollIntoView({ block: "center" });
    say($(".placed h2").textContent);
  },
  undo() { P.set(state, "done", current, undefined); save(); route(); },
  "copy-code": (b) => copy(modules[b.dataset.m - 1].project.code, b),
  "copy-helper": (b) => copy(helper, b),
  backup: (b) => copy(JSON.stringify(state), b),
  restore() {
    let raw;
    try { raw = JSON.parse($("#restore").value); } catch { /* handled below */ }
    if (!raw || typeof raw.done !== "object" || raw.done === null) { $("#restored").textContent = "That is not a backup from this course. Nothing was changed."; return; }
    P.replace(state, P.clean(raw));
    save(); route(); say("Progress restored");
  },
  reset() { P.replace(state, P.blank()); save(); route(); say("Progress deleted"); },
  async "sync-on"(b) { b.disabled = true; b.textContent = "Turning on"; await Sync.create(); showSync(); $("#sync-key")?.focus(); },
  async "sync-join"(b) {
    b.disabled = true;
    const problem = await Sync.join($("#sync-join").value);
    if (problem) { b.disabled = false; $("#sync-status").textContent = problem; } else route();
  },
  "sync-copy": (b) => copy(Sync.key, b),
  "sync-leave"() { Sync.leave(); showSync("Sync is off on this device. The online copy is still there, so keep your key if you want to come back."); },
  async "sync-erase"(b) { b.disabled = true; const problem = await Sync.erase(); showSync(problem || "The online copy is deleted. Progress in this browser is unchanged."); },
  again: () => route(),
  "next-card": () => route(),
};
main.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.classList.contains("option")) {
    answer(b, (_, right) => {
      const after = $("#after");
      if (challenge) {
        const l = challenge.picks[challenge.at++];
        if (right) challenge.right++;
        after.innerHTML = `<button type="button" class="primary" data-act="next-card">${challenge.at < 10 ? "Next question" : "See your result"}</button><a class="button" href="#lesson-${l.id}">Leave and read ${esc(l.title)}</a>`;
        $("button", after).focus();
      } else if (after) { after.innerHTML = `<button type="button" class="primary" data-act="next-card">${dueLessons().length ? "Next question" : "Finish review"}</button>`; $("button", after).focus(); }
    });
  } else actions[b.dataset.act]?.(b);
});
main.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.note) { P.set(state, "notes", t.dataset.note, t.value || undefined); save(); $("#moments").innerHTML = momentsHtml(t.value); }
  if (t.dataset.task) {
    if (t.checked) earn("tasks", t.dataset.task); else { P.set(state, "tasks", t.dataset.task, undefined); save(); }
    say(t.checked ? `Task done, ${P.XP.tasks} XP` : "Task not done");
  }
  if (t.id === "pace" && t.value >= 1 && t.value <= 160) { P.set(state, "pref", "pace", Math.floor(t.value)); save(); showPace(); }
  if (t.id === "goal" && t.value >= 1 && t.value <= 12) { P.set(state, "pref", "goal", Math.floor(t.value)); save(); $(".today").outerHTML = todayHtml(); }
});
// Another tab or device saved. Join both, and refresh the page unless someone is typing or answering.
function absorb(other) {
  const before = JSON.stringify(state.t);
  state = P.merge(state, P.clean(other));
  if (JSON.stringify(state.t) === before) return state;
  try { localStorage.setItem(P.KEY, JSON.stringify(state)); } catch { canSave = false; }
  showDue();
  const view = location.hash.slice(1) || "roadmap", box = $("#notes");
  if (box && document.activeElement !== box) { box.value = state.notes[current] || ""; $("#moments").innerHTML = momentsHtml(box.value); }
  if ((view === "roadmap" || view === "progress") && !main.contains(document.activeElement)) route(true);
  return state;
}
addEventListener("storage", (e) => { if (e.key === P.KEY && e.newValue) { try { absorb(JSON.parse(e.newValue)); } catch { /* ignore a broken copy */ } } });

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
Sync.init({ state: () => state, absorb, changed: () => { const s = $("#sync-status"); if (!!Sync.key !== !!$("#sync-key")) showSync(); else if (s) s.textContent = Sync.message; } });
}
