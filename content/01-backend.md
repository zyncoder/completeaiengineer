# Backend Engineering
An AI product is a backend with an unusually slow, expensive and unreliable dependency. These twenty topics are what keep it standing.

## 1 HTTP & REST
~~ Think of ordering at a restaurant. You tell the waiter what you want, the kitchen makes it, and the waiter brings it back. HTTP is the polite way computers place that order, and REST is the agreed menu that says what you can ask for.
HTTP is a request and a response. The request has a method, a path, headers and an optional body. The response has a status code, headers and a body. REST is a set of conventions on top: URLs name things (`/orders/42`), methods say what to do to them.

`GET` reads and must not change anything. `POST` creates. `PUT` replaces, `PATCH` changes part, `DELETE` removes. Status codes carry the outcome: 2xx worked, 4xx means the caller must change something, 5xx means the server failed and a retry may help.

```http
POST /orders HTTP/1.1
Content-Type: application/json

{"sku": "A-100", "qty": 2}

HTTP/1.1 201 Created
Location: /orders/42
```
!! Returning `200` with `{"error": "..."}` in the body. Clients, proxies and dashboards all read the status code first, so the failure becomes invisible.
>> Run `curl -v https://example.com` and label every line: method, path, request header, status, response header, body.
?? A client sends JSON with a missing required field. Which status fits best?
- 500, because the server could not process it
+ 422 or 400, because the caller must fix the request
- 200, with an error message in the body
== The 4xx range says "change your request". A 5xx would invite pointless retries and page your on-call engineer.
@@ An overview of HTTP | MDN Web Docs | https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview
@@ Richardson Maturity Model | Martin Fowler | https://martinfowler.com/articles/richardsonMaturityModel.html

## 2 API design
~~ Imagine a toy box where every drawer has a clear label and opens the same way. Anyone can find the cars without asking you. A good API is like that: names make sense, everything works the same way, and it tells you nicely when you made a mistake.
Design from the caller's side. Name resources as plural nouns, keep the shape of similar endpoints identical, and return errors in one consistent structure with a stable machine-readable code and a human-readable message.

Anything that can grow needs pagination from day one. Offset pagination (`?page=5`) is simple, but skips or repeats rows when data changes. Cursor pagination (`?after=ord_42`) stays correct and stays fast, because the database seeks directly to the cursor.

Adding an optional field is safe. Renaming, removing or changing the type of a field breaks someone, so put breaking changes behind a version.

```json
{"error": {"code": "quota_exceeded", "message": "Monthly limit reached.", "request_id": "req_9f2"}}
```
!! Exposing your database tables directly as the API. You then cannot change a column without breaking every client.
>> Write the endpoints for a chat app (conversations, messages) on paper: paths, methods, one success body and one error body each.
?? Why prefer cursor pagination for a busy, growing table?
- It lets users jump straight to page 500
+ It stays consistent when rows are inserted, and avoids scanning skipped rows
- It removes the need for an index
== Offset has to walk past every skipped row, and new inserts shift the pages. The cursor needs an index on its sort key to be fast.
@@ Web API design best practices | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/best-practices/api-design
@@ Best practices for using the REST API | GitHub Docs | https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api

## 3 Auth: JWT, OAuth
~~ At a fair you show your ticket once and get a wristband. After that, each ride only checks the wristband. A JWT is that wristband. OAuth is like asking your parent to give a friend a wristband that works for one ride only, without handing over their house keys.
Authentication asks who you are. Authorization asks what you may do. They fail separately: a missing or bad identity is `401`, a known identity without permission is `403`.

A JWT is a signed token holding claims such as user id and expiry. The server verifies the signature without a database lookup, which makes it fast, and also hard to revoke. The usual answer is a short-lived access token plus a longer-lived refresh token that is stored and can be revoked.

OAuth 2.0 is a way to let one app act on a user's data in another without sharing the password. OpenID Connect adds login on top. For user-facing apps, use the authorization code flow with PKCE.
!! A JWT is signed, not encrypted. Anyone holding it can read the payload, so never put secrets inside.
>> Decode a sample JWT at the command line by base64-decoding its middle part. Notice that you needed no key.
?? A user is fired and must lose access now. Their JWT is valid for 24 hours. What is the design flaw?
- The token should have been encrypted
+ The access token lives too long and nothing checks for revocation
- JWTs should be stored in Postgres
== Stateless verification means the server never asks whether the user still exists. Short expiry plus a revocable refresh token limits the window.
@@ Introduction to JSON Web Tokens | jwt.io | https://www.jwt.io/introduction
@@ OAuth 2 Simplified | Aaron Parecki | https://aaronparecki.com/2012/07/29/7/oauth2-simplified

## 4 Postgres
~~ Picture a very careful librarian who keeps everything in neat tables, never loses a page and can answer tricky questions like "which books did Asha borrow in June?" Postgres is that librarian for your app.
Postgres stores rows in tables with types, constraints and relationships. Let the database defend your data: `NOT NULL`, `UNIQUE`, `CHECK` and foreign keys keep working when application code has a bug.

It is a good default for AI products because one system covers relational data, JSON documents (`jsonb`), full-text search and vectors ([[45]]). Reach for a separate store when you have measured a need.

Connections are expensive, since each is a server process. Use a pool in the app, or PgBouncer in front, especially with serverless functions.

```sql
CREATE TABLE messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id bigint NOT NULL REFERENCES conversations(id),
  role text NOT NULL CHECK (role IN ('user','assistant','tool')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
```
!! Building SQL by joining strings. Always pass values as parameters, or you have SQL injection.
>> Create the tables for users, conversations and messages. Try to insert a message with a role that does not exist and read the error.
?? What does a `CHECK` constraint give you that validation in Python does not?
- Faster inserts
+ Protection from every writer, including scripts and future services
- Automatic indexes
== Application checks only cover the code paths that remember to call them.
@@ PostgreSQL tutorial | PostgreSQL docs | https://www.postgresql.org/docs/current/tutorial.html
@@ Constraints | PostgreSQL docs | https://www.postgresql.org/docs/current/ddl-constraints.html

## 5 Indexes
~~ To find "dinosaurs" in a big book, you could read every page, or look in the index at the back and jump straight there. A database index is the same trick. It makes finding fast, but someone has to update it every time a page is added.
Without an index, finding rows means reading the entire table. A B-tree index keeps a column sorted, so the database walks a few levels to the match. It serves equality, ranges and `ORDER BY`.

Column order matters in a composite index. An index on `(conversation_id, created_at)` serves "latest messages in this conversation" perfectly, and is of little use for a query on `created_at` alone. Put equality columns first, then the range or sort column.

Every index slows writes and takes space. Add them for queries you really run.

```sql
CREATE INDEX ON messages (conversation_id, created_at DESC);
EXPLAIN ANALYZE SELECT * FROM messages
WHERE conversation_id = 7 ORDER BY created_at DESC LIMIT 20;
```
!! Wrapping an indexed column in a function, as in `WHERE lower(email) = ...`. A plain index on `email` cannot help. Index the expression instead.
>> Load 500,000 rows, run `EXPLAIN ANALYZE` before and after adding an index, and write down both times.
?? You have an index on `(tenant_id, created_at)`. Which query uses it best?
- `WHERE created_at > '2026-01-01'`
+ `WHERE tenant_id = 5 ORDER BY created_at DESC LIMIT 20`
- `WHERE lower(name) = 'asha'`
== The leading column is fixed by equality, and the rows are then already in order.
@@ Anatomy of an SQL index | Use The Index, Luke | https://use-the-index-luke.com/sql/anatomy
@@ Index types | PostgreSQL docs | https://www.postgresql.org/docs/current/indexes-types.html

## 6 Transactions
~~ When you swap a football card with a friend, both cards must change hands. If one of you runs off halfway, the swap should not count. A transaction makes sure all the steps happen, or none of them do.
A transaction groups statements so that all of them happen or none do. ACID names the promises: atomic, consistent, isolated, durable.

Isolation is where bugs hide. Postgres defaults to Read Committed, where each statement sees the latest committed data. Two requests can both read a balance of 100, both subtract 80, and both write 20. Fix this with an atomic update that checks its own condition, with `SELECT ... FOR UPDATE`, or with Serializable isolation and a retry.

```sql
UPDATE accounts SET credits = credits - 80
WHERE id = 1 AND credits >= 80;   -- 0 rows updated means not enough
```
!! Calling a slow LLM API inside an open transaction. It holds locks and a connection for seconds. Do the call first, then write.
>> Open two `psql` windows and reproduce the lost update. Then fix it with the statement above.
?? Two requests read credits = 100 and each writes back 20 after spending 80. What went wrong?
- Durability failed
+ A read-then-write race: neither saw the other's change
- The index was missing
== Each decision was based on stale data. Put the check and the write in one statement, or lock the row.
@@ Transactions | PostgreSQL docs | https://www.postgresql.org/docs/current/tutorial-transactions.html
@@ Transaction isolation | PostgreSQL docs | https://www.postgresql.org/docs/current/transaction-iso.html

## 7 Redis caching
~~ If your little sister asks "what's for dinner?" ten times, you don't walk to the kitchen each time. You remember the answer. Redis is a super-fast memory for answers people keep asking for. You just have to ask again once dinner might have changed.
Redis keeps data in memory, so reads usually take well under a millisecond on a nearby server. The common pattern is cache-aside: look in the cache, on a miss read the database, store the result with an expiry.

Every cache needs an answer to "how does this become wrong, and for how long is that acceptable?" A TTL bounds staleness. Deleting the key after a write shortens it further.

Watch for the stampede: a popular key expires and a thousand requests recompute it together. Let one caller rebuild it behind a short lock, and add random jitter to TTLs.

```python
def get_user(uid):
    key = f"user:{uid}"
    if (hit := r.get(key)) is not None:
        return json.loads(hit)
    user = db.fetch_user(uid)
    r.set(key, json.dumps(user), ex=300)
    return user
```
!! Leaving the tenant or user id out of the cache key. One customer then sees another's data.
>> Add cache-aside to one slow function and log the hit rate for ten minutes of use.
?? A hot key expires and the database is hit by 1,000 identical queries. What helps most?
- A shorter TTL
+ Letting one request rebuild the value while others wait or use the stale copy
- Moving the key to another database
== This is a cache stampede. A shorter TTL would make it happen more often.
@@ Caching best practices | Amazon Web Services | https://aws.amazon.com/caching/best-practices/
@@ Caching challenges and strategies | Amazon Builders' Library | https://aws.amazon.com/builders-library/caching-challenges-and-strategies/

## 8 Rate limiting
~~ A slide at the park works best when children go one at a time. If everyone jumps on together, nobody gets down. Rate limiting is the grown-up at the top who says "wait your turn", so the slide keeps working for everybody.
Rate limits protect you from abuse, from bugs in client code, and in AI products from a very large bill. Decide what to count (requests, tokens, money) and per whom (user, API key, IP).

A token bucket holds up to N tokens and refills steadily. Each request spends one, which allows short bursts and enforces an average. A fixed window is simpler, but lets a caller send double the limit around the boundary. A sliding window smooths that out.

Return `429` with a `Retry-After` header. With several servers, keep the counter in Redis and update it atomically.

```python
def allow(b, now, rate=1.0, burst=10):
    b.tokens = min(burst, b.tokens + (now - b.last) * rate)
    b.last = now
    if b.tokens < 1: return False
    b.tokens -= 1
    return True
```
!! Reading the counter and then writing it in two steps. Parallel requests slip through. Use a Lua script or an atomic `INCR`.
>> Implement the bucket above and test it with a fake clock: 10 quick calls pass, the 11th fails, one second later one passes.
?? The limit is 100 per minute with a fixed window. How many requests can land within two seconds?
- 100
+ 200
- 3
== 100 at 11:59:59 and another 100 at 12:00:00, because the counter resets at the boundary.
@@ Scaling your API with rate limiters | Stripe | https://stripe.com/blog/rate-limiters
@@ Token bucket | Wikipedia | https://en.wikipedia.org/wiki/Token_bucket

## 9 Message queues
~~ In a busy café the person at the till writes your order on a slip and sticks it on a rail. The cooks take slips when they are ready. The till never has to wait for the cooking. A message queue is that rail of slips.
A queue separates accepting work from doing it. The API writes a message and answers at once. Workers take messages at their own pace. Spikes make the queue longer and leave the service up.

RabbitMQ and SQS hand each message to one worker and remove it once acknowledged. Kafka keeps an ordered log that many consumers read independently and can replay.

Most queues deliver at least once. If a worker dies after doing the work and before acknowledging, the message comes back, so handlers must be idempotent ([[12]]). Messages that keep failing belong in a dead-letter queue, where a person can look at them.
!! Having no alert on queue age. Depth can look normal while the oldest message has waited an hour.
>> Draw the path of a "summarise this PDF" request: what is in the message, who acknowledges it and when, where it goes after five failures.
?? A worker crashes after sending an email but before acknowledging. What happens?
- The message is lost
+ It is redelivered, and without protection the email is sent twice
- The queue detects the email was sent
== The queue only knows about acknowledgements. Guarding against duplicates is your job.
@@ Queue-Based Load Leveling pattern | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/patterns/queue-based-load-leveling
@@ What is a message queue? | Amazon Web Services | https://aws.amazon.com/message-queue/

## 10 Background jobs
~~ When you post a letter, you don't stand by the box until it arrives. You drop it in and go and play, and the postman does the slow part. Background jobs let an app say "got it!" straight away and finish the slow work later.
Anything longer than about a second, or that calls a slow third party, should leave the request path. Return `202 Accepted` with a job id, and let the client poll, subscribe or receive a webhook.

Give each job a state (`queued`, `running`, `done`, `failed`), an attempt count, a timeout and a saved error. Common tools are Celery or RQ in Python and BullMQ in Node. Postgres alone can work well as a queue using `FOR UPDATE SKIP LOCKED`.

```sql
UPDATE jobs SET state='running', attempts=attempts+1
WHERE id = (SELECT id FROM jobs WHERE state='queued'
            ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
RETURNING *;
```
!! Passing whole objects as job arguments. They are stale by the time the job runs. Pass the id and reload.
>> Take a slow endpoint and split it: one route that creates a job, one that reports status.
?? What does `SKIP LOCKED` achieve here?
- It ignores failed jobs
+ Several workers can each claim a different job without waiting for one another
- It speeds up the index
== Rows another worker has locked are passed over, so claims do not block or collide.
@@ First steps with Celery | Celery docs | https://docs.celeryq.dev/en/stable/getting-started/first-steps-with-celery.html
@@ Background jobs guidance | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/best-practices/background-jobs

## 11 Webhooks
~~ You could ring the pizza shop every minute to ask "is it ready?" Or you leave your number and they ring you. A webhook is leaving your number: the other app calls you when something happens.
A webhook is an HTTP request that another service sends to you when something happens. It saves you from polling.

Three rules cover most trouble. Verify the signature, usually an HMAC of the raw body with a shared secret, because your URL is public. Respond with a 2xx quickly and do the work in a queue, since senders time out in seconds. Expect duplicates and out-of-order delivery: store the event id and ignore repeats.

```python
expected = hmac.new(secret, raw_body, hashlib.sha256).hexdigest()
if not hmac.compare_digest(expected, header_sig):
    return 401
```
!! Verifying the signature against re-serialised JSON. Key order or spacing changes and the check fails. Use the raw bytes.
>> Write a receiver that verifies a signature, stores the event id and returns 200. Send the same event twice.
?? Why acknowledge before processing?
- It skips signature verification
+ Slow processing causes the sender to time out and send again
- It guarantees ordering
== Persist the event, answer, then work. Otherwise retries pile onto a system that is already slow.
@@ Receive Stripe events in your webhook endpoint | Stripe docs | https://docs.stripe.com/webhooks
@@ Best practices for using webhooks | GitHub Docs | https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks

## 12 Idempotency
~~ Press a lift button once or ten times and the lift still comes just once. That is idempotency: doing the same thing again changes nothing extra. It matters most with money, because nobody wants to pay twice for one ice cream.
An operation is idempotent when doing it twice has the same effect as doing it once. Networks lose responses, so a client that times out cannot tell whether its request worked. It retries, and without idempotency it may charge twice.

`GET`, `PUT` and `DELETE` are idempotent by definition. For `POST`, the client sends a unique `Idempotency-Key`. The server stores the key with the response and returns the stored response on a repeat.

```sql
INSERT INTO idempotency_keys (key, request_hash)
VALUES ($1, $2) ON CONFLICT (key) DO NOTHING;
-- 0 rows inserted: seen before, return the saved response
```
!! Generating a new key on each retry. The key must identify the intent, so create it once before the first attempt.
>> Add an idempotency key to a "create payment" function and call it twice in parallel. Only one row should exist.
?? Where should the idempotency key be created?
- On the server, when the request arrives
+ On the client, once, before the first attempt
- By the load balancer
== Only the client knows that the second request is the same intent as the first.
@@ Designing robust and predictable APIs with idempotency | Stripe | https://stripe.com/blog/idempotency
@@ Making retries safe with idempotent APIs | Amazon Builders' Library | https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/

## 13 Retries & backoff
~~ If a friend doesn't answer the door, you knock again, but you don't hammer on it non-stop. You wait a little, then a bit longer. And if the whole class is at the door, everyone waits a different time so you don't all knock at once.
Retry failures that may pass on their own: timeouts, `429`, `502`, `503`. Do not retry `400` or `401`, which will fail the same way forever.

Wait longer after each attempt (exponential backoff) and add randomness (jitter). Without jitter, every client that failed together retries together, and the recovering service falls over again. Honour `Retry-After` when present, and cap both the attempts and the total time.

```python
for attempt in range(5):
    try:
        return call()
    except Retryable:
        if attempt == 4: raise
        time.sleep(random.uniform(0, min(30, 2 ** attempt)))
```
!! Retrying at every layer. Three layers with three attempts each turn one request into 27 calls. Retry in one place.
>> Write a fake function that fails twice then succeeds. Wrap it with the loop above and print the waits.
?? What is jitter for?
- Making each retry faster
+ Spreading clients out so they do not all retry at the same moment
- Avoiding duplicate side effects
== Synchronised retries are a self-made traffic spike. Duplicate side effects are handled by idempotency.
@@ Timeouts, retries and backoff with jitter | Amazon Builders' Library | https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
@@ Exponential backoff and jitter | AWS Architecture Blog | https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/

## 14 Timeouts
~~ In hide and seek you don't look for one friend forever. After a while you shout "I give up!" and carry on. A timeout tells a computer how long to wait for an answer before it stops waiting and does something else.
Every network call needs a timeout. Without one, a slow dependency holds your threads and connections until you are down too. Many HTTP libraries wait forever by default.

Set a connect timeout (short) and a read timeout (based on the real p99 of that call). LLM calls are long, so for streaming, use a limit on time to first token and on the gap between chunks along with an overall limit. Pass the remaining deadline downstream, so nobody works on a request the user has given up on.

A circuit breaker stops calling a dependency after repeated failures, fails fast for a while, then lets one trial request through.
!! A server timeout longer than the client's. The user leaves, and you go on paying for tokens nobody will read.
>> Find every outgoing HTTP call in a project you know. List which have no explicit timeout.
?? A dependency starts answering in 60 seconds. You have no timeouts. What fails first?
- Only the feature that uses it
+ Eventually the entire service, as workers fill up waiting
- The database indexes
== Waiting requests hold workers. When none are free, even healthy endpoints stop answering.
@@ Addressing cascading failures | Google SRE Book | https://sre.google/sre-book/addressing-cascading-failures/
@@ Timeouts | HTTPX docs | https://www.python-httpx.org/advanced/timeouts/

## 15 WebSockets, SSE
~~ A walkie-talkie lets both people talk whenever they like. That is a WebSocket. A radio only talks to you, and you just listen. That is server-sent events, and it is perfect for watching an AI's answer appear word by word.
Normal HTTP ends when the response does. For live updates you have two main tools.

Server-Sent Events keep one HTTP response open and send text events from server to client. The browser reconnects by itself with `EventSource`. It works well with proxies and is the usual way to stream LLM tokens. WebSockets are a separate two-way protocol, suited to chat presence, games and voice, and need more work for load balancing, authentication and reconnects.

```text
data: {"delta": "Hel"}

data: {"delta": "lo"}

event: done
data: {}
```
!! A proxy that buffers the response. The stream works on your laptop and arrives in one lump in production. Turn off buffering for that route.
>> Write a small endpoint that emits one number per second as SSE. Read it with `curl -N`.
?? You need to show an LLM answer as it is generated. What is the simplest fit?
- WebSockets, because tokens are fast
+ SSE, because data flows one way over ordinary HTTP
- Polling every 50 ms
== The prompt goes up once in a normal request and only the server speaks after that.
@@ Using server-sent events | MDN Web Docs | https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events
@@ The WebSocket API | MDN Web Docs | https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API

## 16 Docker
~~ Imagine a lunchbox packed with your sandwich, your fork and your napkin. You can open it at school, at the park or at Grandma's and it is always the same lunch. Docker packs an app with everything it needs so it runs the same anywhere.
A Docker image packs your app with its exact dependencies. A container is a running instance. It is isolated by the host kernel, which makes it much lighter than a virtual machine.

Each Dockerfile instruction makes a cached layer. Copy the dependency list and install before copying your code, so a code change does not reinstall everything. Use a slim base, run as a non-root user, and keep secrets out: a layer keeps them even if a later line deletes the file.

```dockerfile
FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
USER 1000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0"]
```
!! Binding the server to `127.0.0.1` inside the container. It is unreachable from outside. Use `0.0.0.0`.
>> Containerise any small app. Change one line of code, rebuild, and confirm the dependency layer says `CACHED`.
?? Why copy `requirements.txt` before the rest of the code?
- Docker requires it
+ So the install layer stays cached until dependencies change
- It makes the image more secure
== A changed layer invalidates everything after it. Source changes often, dependencies rarely.
@@ What is a container? | Docker docs | https://docs.docker.com/get-started/docker-overview/
@@ Building best practices | Docker docs | https://docs.docker.com/build/building/best-practices/

## 17 CI/CD
~~ Think of a toy factory where every new toy goes along a belt. A robot checks the wheels, another checks the paint, and only good toys get boxed and sent. CI/CD is that belt for code: check it every time, then send it out by itself.
Continuous integration builds and tests every change automatically. Continuous delivery keeps the result ready to release, and continuous deployment releases it without a manual step.

A useful pipeline runs the cheapest checks first: lint, types, unit tests, build, integration tests, deploy to staging, deploy to production. Build the artifact once and promote the same one through each environment. For AI features add an eval step ([[93]]).

```yaml
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: "3.13" }
      - run: pip install -r requirements.txt
      - run: pytest
```
!! Rolling back by writing a new fix under pressure. Practise redeploying the previous version so it takes one command.
>> Add the workflow above to a repo. Break a test on purpose and check that the change is blocked.
?? Why promote one built image instead of rebuilding for production?
- It uses less disk
+ What you tested is then exactly what you ship
- Production cannot run builds
== A rebuild can pick up a newer dependency, and then the tested version is not the deployed one.
@@ Continuous integration | Martin Fowler | https://martinfowler.com/articles/continuousIntegration.html
@@ Understanding GitHub Actions | GitHub Docs | https://docs.github.com/en/actions/get-started/understand-github-actions

## 18 Logging
~~ A ship's captain writes down what happens each day. If something goes wrong, you read the book to find out when and why. Logs are an app's diary. They help most when every entry is written the same way, and never contain secrets.
Logs answer "what happened to this request?" Write them as structured JSON so they can be filtered by field, and give each request an id that is passed to every service and included on every line.

Use levels with discipline. `ERROR` means someone should look. `INFO` records business events. `DEBUG` is off in production.

For LLM calls log the model, prompt version, token counts, latency, finish reason and cost. Treat full prompts and answers as personal data: restrict access, redact, and set retention ([[127]]).

```json
{"level":"info","event":"llm_call","request_id":"req_9f2","model":"small-v3",
 "prompt_version":"support@14","in_tok":1820,"out_tok":211,"ms":1430}
```
!! Logging whole request objects, with `Authorization` headers inside. Allow-list the fields you log.
>> Add a request id to a small app and make it appear on every log line for that request.
?? What makes logs from five services usable together?
- Writing them all at DEBUG level
+ A shared request id on every line
- Longer messages
== With one id you can filter to a single request's path across all services.
@@ Treat logs as event streams | The Twelve-Factor App | https://12factor.net/logs
@@ Logging cheat sheet | OWASP | https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html

## 19 Metrics
~~ A car dashboard shows speed, fuel and engine heat with a few dials. You don't need to open the bonnet to know something is wrong. Metrics are the dials for your app: a few numbers you watch all the time.
Metrics are numbers over time, cheap to store and good for alerts. Logs explain a single event. Metrics show the trend.

Start with rate, errors and duration for every service. Use a histogram for duration and look at percentiles: an average of 300 ms can hide the 1% of users who wait ten seconds. Prometheus collects the numbers and Grafana draws them.

Alert on symptoms users feel, such as error rate or p95 latency, and use causes such as CPU for diagnosis.
!! Using user id as a metric label. Every distinct value creates a new time series and the metrics store falls over. Put that in logs.
>> Pick one service. Write its three core metrics and one alert with a threshold and a duration.
?? Average latency is steady, but users complain of slowness. What do you check?
- CPU temperature
+ p95 and p99 latency
- The total number of requests ever served
== A slow tail barely moves the mean.
@@ Metric types | Prometheus docs | https://prometheus.io/docs/concepts/metric_types/
@@ Monitoring distributed systems | Google SRE Book | https://sre.google/sre-book/monitoring-distributed-systems/

## 20 Load balancing
~~ At the supermarket, a helper points you to the shortest queue so no till gets swamped. If one till breaks, the helper stops sending people there. A load balancer is that helper for computers.
A load balancer spreads requests over several servers and stops sending to those that fail a health check. That gives capacity and lets you deploy without downtime.

Round robin works when requests cost about the same. Least-connections is better when they vary, and LLM requests vary a lot. Layer 4 balancers route by connection, layer 7 ones can read HTTP and route by path or header.

Keep app servers stateless: sessions in Redis or a token, files in object storage. Then any server can take any request.
!! A health check that tests the database. One slow database marks every server unhealthy and takes the whole site down. Check only that the process can serve.
>> Run two copies of an app behind Nginx or Caddy. Stop one while sending requests and count the failures.
?? Requests take between 1 and 60 seconds. Which strategy fits best?
- Round robin
+ Least connections
- Always the first server
== Round robin counts requests and ignores that some servers are still busy with long ones.
@@ What is load balancing? | Amazon Web Services | https://aws.amazon.com/what-is/load-balancing/
@@ Load balancing at the frontend | Google SRE Book | https://sre.google/sre-book/load-balancing-frontend/

# Capstone: URL shortener with a rate limiter and job queue
Build a service that shortens URLs, redirects visitors, limits each caller, and counts clicks through a background queue so redirects stay fast.
- [ ] `POST /links` validates the URL and returns a short code with 201
- [ ] `GET /{code}` redirects with 302, unknown codes return 404
- [ ] The same `Idempotency-Key` never creates two links
- [ ] An 11th rapid request gets 429 with `Retry-After`
- [ ] Clicks are counted by a worker that retries and keeps failed jobs
- [ ] Next step: move SQLite to Postgres, the limiter to Redis, and put it in Docker with CI
file: capstones/shortener.py
