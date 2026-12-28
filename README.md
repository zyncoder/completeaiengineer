# Complete AI Engineer

A self-paced course: 160 short written lessons in 8 modules, and a runnable project for each module.

**Live: https://complete-ai-engineer.rajeevroyuni.workers.dev**

Every lesson has a short video, an explanation for a 10-year-old, a full explanation, a common mistake, an exercise, a quiz question, two reading recommendations and space for notes. Quiz questions come back after 1, 3, 7, 21 and 60 days.

## How progress works

- **Emblems.** Each module has a picture made of 20 tiles. A finished lesson places its tile. Passing the module challenge (8 of 10) turns the ground gold.
- **XP.** Lesson 10, video 5, project task 10, each new level of a quiz question 3, each right challenge answer 5. A wrong answer never takes XP away.
- **Steps and streaks.** A step is a finished lesson, watched video, answered question or ticked project task. One step a day keeps the streak.
- **Videos.** They continue where you stopped. "Note this moment" puts the time in your notes, and that time becomes a button that jumps the video there. The credit comes after 80% of a video, or 10 minutes of a long one.

The rules are in `site/state.js`.

## Open the course

```bash
python3 -m http.server -d site 8080
```

Then go to http://localhost:8080. Opening `site/index.html` directly also works, but YouTube does not play inside local files, so videos open in a new tab there. `site/` is static and can be hosted anywhere.

Progress is saved in the browser. On the live site, Progress > Sync between devices keeps an online copy.

## The Worker

`worker/index.js` runs on Cloudflare. It serves `site/` and stores synced progress in a D1 database. A learner is identified by a random key made in their browser. Only a hash of the key is stored, and there are no accounts, names or emails.

```bash
npm install
npm run db:local && npm run dev     # http://localhost:8787
npm test                            # progress rules
npm run test:api                    # with the dev server running
npm run deploy                      # needs: npx wrangler login
```

## Projects

Python 3.10 or newer, no packages. Each runs offline with a stand-in for the model.

| Module | Project | Check it |
|---|---|---|
| 1 Backend | URL shortener, rate limiter, job queue | `python3 capstones/shortener.py check` |
| 2 LLMs | Streaming chatbot with token counter | `python3 capstones/chatbot.py check` |
| 3 RAG | Cited answers over notes | `python3 capstones/rag.py check` |
| 4 Agents | Meeting-booking agent | `python3 capstones/agent.py check` |
| 5 Evals | 50-question eval set for project 3 | `python3 capstones/evals.py --min-pass 0.9` |
| 6 System design | LLM gateway | `python3 capstones/gateway.py check` |
| 7 Security | Attack and guard an agent | `python3 capstones/guard.py check` |
| 8 Deployment | Load test and cost per 1,000 requests | `python3 capstones/bench.py check` |

To use a real model in projects 2, 3, 4, 5 and 8, point them at any OpenAI-compatible server:

```bash
export LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=llama3.2 LLM_API_KEY=none
```

## Change the content

Lessons are Markdown in `content/`. After an edit, run `node scripts/build.mjs`. In a lesson, `~~` is the explanation for a 10-year-old, `!!` is the common mistake, `>>` the exercise, `??` the question, `+` the right option, `-` a wrong one and `==` the explanation. `@@ Title | Source | https://...` is a reading recommendation. `[[45]]` links to lesson 45.

Videos are in `content/videos.json`, with their length in minutes. The build stops if two lessons share a video, if one is longer than 30 minutes, or if a lesson has fewer than two reading links.
