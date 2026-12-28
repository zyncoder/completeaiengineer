"""Module 8 capstone: load-test an OpenAI-compatible server and work out cost per 1,000 requests.

    python3 capstones/bench.py --gpu-hour 2.50                         built-in simulated server
    LLM_BASE_URL=http://localhost:8000/v1 LLM_MODEL=... \\
        python3 capstones/bench.py --gpu-hour 2.50                     your vLLM or Ollama server
    python3 capstones/bench.py check
"""
import argparse
import json
import math
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import llm

PROMPTS = ["Explain what an index does in a database.", "Write a haiku about rain.",
           "List three uses of a message queue.", "What is a context window?"]


def fake_server(slots=4, tokens=20, step=0.005):
    """Simulated model server with a fixed number of slots, so waiting appears under load."""
    gate = threading.Semaphore(slots)

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            with gate:
                time.sleep(0.02)  # prefill
                for i in range(tokens):
                    self.event({"choices": [{"delta": {"content": f"t{i} "}}]})
                    time.sleep(step)
            self.event({"choices": [], "usage": {"prompt_tokens": 12, "completion_tokens": tokens}})
            self.wfile.write(b"data: [DONE]\n\n")

        def event(self, obj):
            self.wfile.write(f"data: {json.dumps(obj)}\n\n".encode())
            self.wfile.flush()

        def log_message(self, *args):
            pass

    class Server(ThreadingHTTPServer):
        request_queue_size = 128
    server = Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_port}/v1"


def one(prompt, base_url, max_tokens):
    start, first, text, usage = time.perf_counter(), None, "", None
    try:
        for piece in llm.stream([{"role": "user", "content": prompt}], base_url=base_url, max_tokens=max_tokens):
            if isinstance(piece, dict):
                usage = piece
            else:
                first = first or time.perf_counter()
                text += piece
    except (OSError, ValueError) as e:
        return {"error": str(e)}
    if first is None:
        return {"error": "empty reply"}
    return {"ttft": first - start, "total": time.perf_counter() - start,
            "out": usage["completion_tokens"] if usage else llm.estimate_tokens(text)}


def pct(values, p):
    values = sorted(values)
    return values[max(0, math.ceil(p / 100 * len(values)) - 1)]


def level(concurrency, requests, base_url, max_tokens, gpu_hour):
    start = time.perf_counter()
    with ThreadPoolExecutor(concurrency) as pool:
        results = list(pool.map(lambda i: one(PROMPTS[i % len(PROMPTS)], base_url, max_tokens), range(requests)))
    wall = time.perf_counter() - start
    ok = [r for r in results if "error" not in r]
    row = {"concurrency": concurrency, "ok": len(ok), "failed": len(results) - len(ok), "wall": wall}
    if ok:
        row |= {"ttft_p50": pct([r["ttft"] for r in ok], 50), "ttft_p95": pct([r["ttft"] for r in ok], 95),
                "total_p50": pct([r["total"] for r in ok], 50), "total_p95": pct([r["total"] for r in ok], 95),
                "tok_s": sum(r["out"] for r in ok) / wall,
                "per_1k": gpu_hour * (wall / 3600) / len(ok) * 1000}
    else:
        row["example_error"] = results[0]["error"]
    return row


def bench(levels, requests, base_url, max_tokens, gpu_hour):
    print(f"{'users':>5} {'ok':>4} {'fail':>4} {'ttft p50':>9} {'ttft p95':>9} {'total p50':>9} {'total p95':>9} {'tok/s':>7} {'$/1k req':>9}")
    rows = []
    for c in levels:
        r = level(c, requests, base_url, max_tokens, gpu_hour)
        rows.append(r)
        if r["ok"]:
            print(f"{c:>5} {r['ok']:>4} {r['failed']:>4} {r['ttft_p50']:>8.3f}s {r['ttft_p95']:>8.3f}s "
                  f"{r['total_p50']:>8.3f}s {r['total_p95']:>8.3f}s {r['tok_s']:>7.0f} {r['per_1k']:>9.4f}")
        else:
            print(f"{c:>5} {0:>4} {r['failed']:>4}  {r['example_error']}")
    return rows


def check():
    server, url = fake_server()
    low, high = bench([1, 16], 32, url, 64, 3.6)
    assert low["ok"] == high["ok"] == 32
    assert high["tok_s"] > 2 * low["tok_s"], "more users must raise throughput"
    assert high["ttft_p95"] > 2 * low["ttft_p95"], "waiting must show up in TTFT"
    assert abs(low["per_1k"] - 3.6 / 3600 * low["wall"] / 32 * 1000) < 1e-9
    assert pct(list(range(1, 101)), 95) == 95
    server.shutdown()
    server.server_close()
    assert level(1, 2, url, 8, 1)["failed"] == 2, "failures must be counted"
    print("bench: all checks passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        check()
        sys.exit()
    p = argparse.ArgumentParser()
    p.add_argument("--gpu-hour", type=float, required=True, help="price of your server per hour")
    p.add_argument("--requests", type=int, default=32)
    p.add_argument("--max-tokens", type=int, default=128)
    p.add_argument("--levels", type=int, nargs="+", default=[1, 4, 16])
    a = p.parse_args()
    url = llm.BASE_URL
    if not url:
        _, url = fake_server()
        print("Simulated server: these numbers show the method, not a real model.")
    bench(a.levels, a.requests, url, a.max_tokens, a.gpu_hour)
    print("Cost assumes the server is this busy all the time. Idle hours raise it.")
