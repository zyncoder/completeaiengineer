# Complete AI Engineer

A self-paced course: 160 short written lessons in 8 modules, and a runnable project for each module.

Every lesson has an explanation, a common mistake, an exercise, a quiz question, space for notes and a video. The site tracks progress, brings quiz questions back after 1, 3, 7, 21 and 60 days, and has search.

## Open the course

```bash
python3 -m http.server -d site 8080
```

Then go to http://localhost:8080. Opening `site/index.html` directly also works, but YouTube does not play inside local files, so videos open in a new tab there. `site/` is static and can be hosted anywhere.

Progress is saved in the browser. Use Progress > Backup to move it to another device.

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

Lessons are Markdown in `content/`. After an edit, run `node scripts/build.mjs`. In a lesson, `!!` is the common mistake, `>>` the exercise, `??` the question, `+` the right option, `-` a wrong one and `==` the explanation. `[[45]]` links to lesson 45.

Videos are in `content/videos.json`. `"broad": true` shows a note that the video covers more than the lesson.
