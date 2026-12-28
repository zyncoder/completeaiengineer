"""Module 1 capstone: URL shortener + rate limiter + job queue. Standard library only.

    python3 capstones/shortener.py          run the checks
    python3 capstones/shortener.py serve    start on http://localhost:8000
"""
import json
import secrets
import sqlite3
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

SCHEMA = """
CREATE TABLE IF NOT EXISTS links (code TEXT PRIMARY KEY, url TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0, idem_key TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, kind TEXT, payload TEXT,
  state TEXT DEFAULT 'queued', attempts INTEGER DEFAULT 0, run_at REAL DEFAULT 0, error TEXT);
CREATE INDEX IF NOT EXISTS jobs_ready ON jobs (state, run_at);
"""


class Store:
    """One connection behind a lock. Postgres would give you a pool instead."""

    def __init__(self, path=":memory:"):
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.executescript(SCHEMA)
        self.lock = threading.Lock()

    def run(self, sql, *args):
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    def create_link(self, url, idem_key=None):
        # The UNIQUE constraint decides who wins, so parallel retries are safe.
        self.run("INSERT INTO links (code, url, idem_key) VALUES (?,?,?) "
                 "ON CONFLICT (idem_key) DO NOTHING", code := secrets.token_urlsafe(5), url, idem_key)
        if idem_key:
            code = self.run("SELECT code FROM links WHERE idem_key=?", idem_key)[0][0]
        return code

    def enqueue(self, kind, payload):
        self.run("INSERT INTO jobs (kind, payload) VALUES (?,?)", kind, json.dumps(payload))

    def claim(self):
        rows = self.run(
            "UPDATE jobs SET state='running', attempts=attempts+1 WHERE id = (SELECT id FROM jobs "
            "WHERE state='queued' AND run_at<=? ORDER BY id LIMIT 1) RETURNING id, kind, payload, attempts",
            time.time())
        return rows[0] if rows else None


class TokenBucket:
    def __init__(self, rate=1.0, burst=10, clock=time.monotonic):
        self.rate, self.burst, self.clock = rate, burst, clock
        self.state, self.lock = {}, threading.Lock()

    def take(self, who):
        """Return 0 if allowed, else the seconds to wait."""
        with self.lock:
            now = self.clock()
            tokens, last = self.state.get(who, (self.burst, now))
            tokens = min(self.burst, tokens + (now - last) * self.rate)
            allowed = tokens >= 1
            self.state[who] = (tokens - allowed, now)
            return 0 if allowed else (1 - tokens) / self.rate


def count_click(store, payload):
    store.run("UPDATE links SET clicks = clicks + 1 WHERE code=?", payload["code"])


HANDLERS = {"click": count_click}


def work_once(store, handlers=HANDLERS, max_attempts=3):
    job = store.claim()
    if not job:
        return False
    job_id, kind, payload, attempts = job
    try:
        handlers[kind](store, json.loads(payload))
        store.run("UPDATE jobs SET state='done' WHERE id=?", job_id)
    except Exception as e:  # any failure is recorded; the last one parks the job as 'dead'
        state = "dead" if attempts >= max_attempts else "queued"
        store.run("UPDATE jobs SET state=?, error=?, run_at=? WHERE id=?",
                  state, repr(e), time.time() + 0.1 * 2 ** attempts, job_id)
    return True


def make_server(store, limiter, port=8000):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, body=None, **headers):
            data = json.dumps(body).encode() if body is not None else b""
            self.send_response(status)
            for k, v in headers.items():
                self.send_header(k.replace("_", "-"), str(v))
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            # Read the body first: refusing with unread bytes can reset the connection.
            size = int(self.headers.get("Content-Length") or 0)
            if size > 10_000:
                self.close_connection = True
                return self.reply(413, {"error": {"code": "too_large"}})
            raw = self.rfile.read(size)
            if self.path != "/links":
                return self.reply(404, {"error": {"code": "not_found"}})
            if wait := limiter.take(self.client_address[0]):
                return self.reply(429, {"error": {"code": "rate_limited"}}, Retry_After=int(wait) + 1)
            try:
                url = json.loads(raw)["url"]
                parts = urlparse(url)
                valid = (parts.scheme in ("http", "https") and parts.netloc
                         and not any(c.isspace() or ord(c) < 32 for c in url))
            except (ValueError, KeyError, TypeError, AttributeError):
                valid = False
            if not valid:
                return self.reply(422, {"error": {"code": "invalid_url", "message": "Send {\"url\": \"https://...\"}"}})
            code = store.create_link(url, self.headers.get("Idempotency-Key"))
            self.reply(201, {"code": code}, Location=f"/{code}")

        def do_GET(self):
            code = self.path.strip("/")
            row = store.run("SELECT url FROM links WHERE code=?", code)
            if not row:
                return self.reply(404, {"error": {"code": "not_found"}})
            store.enqueue("click", {"code": code})  # counted later, so redirects stay fast
            self.reply(302, Location=row[0][0])

        def log_message(self, *args):
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def check():
    import http.client
    store = Store()
    server = make_server(store, TokenBucket(rate=0.001, burst=10), port=0)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def call(method, path, body=None, **headers):
        c = http.client.HTTPConnection(*server.server_address, timeout=5)
        c.request(method, path, json.dumps(body) if body else None, headers)
        r = c.getresponse()
        return r, json.loads(r.read() or "null")

    r, first = call("POST", "/links", {"url": "https://example.com/a"}, **{"Idempotency-Key": "k1"})
    assert r.status == 201
    _, again = call("POST", "/links", {"url": "https://example.com/a"}, **{"Idempotency-Key": "k1"})
    assert first == again, "same key must return the same link"
    r, _ = call("GET", "/" + first["code"])
    assert (r.status, r.headers["Location"]) == (302, "https://example.com/a")
    assert call("GET", "/nope")[0].status == 404
    assert call("POST", "/links", {"url": "javascript:alert(1)"})[0].status == 422
    for _ in range(7):
        assert call("POST", "/links", {"url": "https://example.com"})[0].status == 201
    r, _ = call("POST", "/links", {"url": "https://example.com"})
    assert r.status == 429 and int(r.headers["Retry-After"]) > 0, "11th request must be limited"

    while work_once(store):
        pass
    assert store.run("SELECT clicks FROM links WHERE code=?", first["code"]) == [(1,)]

    def always_fails(store, payload):
        raise RuntimeError("boom")
    store.enqueue("bad", {})
    for _ in range(3):
        store.run("UPDATE jobs SET run_at=0")
        work_once(store, {"bad": always_fails})
    assert store.run("SELECT state, attempts FROM jobs WHERE kind='bad'") == [("dead", 3)]
    server.shutdown()
    print("shortener: all checks passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["serve"]:
        store = Store("links.db")

        def worker():
            while True:
                work_once(store) or time.sleep(0.2)
        threading.Thread(target=worker, daemon=True).start()
        print("http://localhost:8000  (Ctrl+C to stop)")
        make_server(store, TokenBucket()).serve_forever()
    check()
