# AI System Design
Model calls are slow, costly and sometimes down. Architecture decides whether users notice.

## 101 Model routing
~~ For a scraped knee you see the school nurse. For a broken arm you go to the hospital. Sending every scraped knee to the hospital would be slow and costly. Model routing sends easy questions to a small AI and hard ones to a big one.
Not every request needs the best model. Routing sends each one to the cheapest model that handles it well: a small model for greetings and simple extraction, a large one for complex reasoning.

You can route by rules (which feature, input length), by a small classifier, by embedding similarity, or by cascade: try the cheap model, check the result, and move up if it falls short. Cascades need a reliable check, or you pay twice.

Begin with a rule per feature. It is transparent and gets much of the saving. Evaluate each route separately, since an average hides a weak one.

```python
def route(req):
    if req.feature == "classify": return "small"
    if req.tokens > 50_000 or req.needs_tools: return "large"
    return "medium"
```
!! A router that costs more time and money than it saves. A large model deciding whether to use a large model is one.
>> Take 30 real requests and mark which ones a small model could handle. Estimate the saving.
?? What does a cascade need to pay off?
- Models from the same vendor
+ A dependable way to tell that the cheap answer is not good enough
- A vector database
== Without this check, bad answers go through or everything is done twice.
@@ RouteLLM: learning to route LLMs with preference data | arXiv | https://arxiv.org/abs/2406.18665
@@ Choosing the right model | Claude docs | https://platform.claude.com/docs/en/about-claude/models/choosing-a-model

## 102 Fallbacks
~~ If it rains on sports day, you have a plan: games in the hall. Not as good, but nobody goes home sad. A fallback is the rainy-day plan for when the first AI doesn't answer.
Every provider has outages, rate limits and slow phases. A fallback defines what happens then: retry briefly, switch to the same model elsewhere (another region or cloud), then to a different model, then a reduced service such as a cached answer or an honest message.

Test the fallback model with your prompts and evals in advance. Models differ in tool format, output style and limits, so an untested fallback fails exactly when you need it.

Use a circuit breaker ([[14]]) so you do not wait for a timeout on each request during an outage. Log which model answered.
!! Falling back on every error. A `400` for an oversized prompt will fail elsewhere too. Switch only for errors that are the provider's.
>> Write down the full fallback chain for one feature, with the trigger and time limit for each step.
?? Which error should not lead to a different provider?
- 503 service unavailable
+ 400 invalid request
- Connection timeout
== The request itself is broken, so sending it to others only adds cost and delay.
@@ Circuit breaker | Martin Fowler | https://martinfowler.com/bliki/CircuitBreaker.html
@@ Avoiding fallback in distributed systems | Amazon Builders' Library | https://aws.amazon.com/builders-library/avoiding-fallback-in-distributed-systems/

## 103 Semantic caching
~~ One child asks "when is break?" and another asks "what time do we go out to play?" Different words, same question, so the teacher gives the same answer. Semantic caching spots that. The danger is treating "break" and "lunch" as the same.
An ordinary cache needs the exact same text. A semantic cache embeds the question and returns a stored answer when a former question is similar enough. "Reset password?" and "How do I change my password?" can share one.

It suits public, stable FAQ content. It is risky for anything personal, recent or detailed: "flights to Delhi on 5 May" and "on 6 May" are almost the same vector and need different answers.

Set a strict threshold from your own data, include tenant, language and version in the key, use a TTL, and check a sample of hits for errors. Try exact caching and prompt caching first.
!! Sharing the cache between users for personalised answers. That is a data leak.
>> Collect 20 pairs of similar questions. Mark which may share an answer, and find a threshold. Does one exist?
?? Which question is safest to cache semantically?
- "What is my balance?"
+ "What are your opening hours?"
- "Any flights to Delhi on 5 May?"
== The answer is the same for everyone, seldom changes and does not depend on small details.
@@ Enable semantic caching | Microsoft Learn | https://learn.microsoft.com/en-us/azure/api-management/azure-openai-enable-semantic-caching
@@ GPT semantic cache | arXiv | https://arxiv.org/abs/2411.05276

## 104 Prefix caching
~~ If two stories start with the same first chapter, you only need to read it once. For the second story you skip to where it changes. Prefix caching does that for the start of a prompt, but the start must match exactly.
This is the server side of prompt caching ([[32]]). The inference server keeps the KV cache of processed prompts in blocks. If a new request begins with the same tokens, it reuses these blocks and starts at the first difference.

When you host models yourself, vLLM and SGLang do this automatically. With several servers, routing matters: the cache sits on one GPU, so send requests with the same prefix to the same server. Plain round robin throws away much of the benefit.

Output is unaffected. Only prefill work is saved, so long shared prompts gain most and short ones hardly at all.
!! Mixing prefix caching with semantic caching. The first reuses computation and always generates a fresh answer. The second returns an old answer.
>> Order the parts of an agent's prompt by how often they change. Does your present order match?
?? Two requests share their first 10,000 tokens. What is saved?
- Generating the output
+ Processing these 10,000 input tokens again
- Loading the model
== Decoding still takes place in full, so the saving is in time to first token and input cost.
@@ Automatic prefix caching | vLLM docs | https://docs.vllm.ai/en/latest/design/prefix_caching/
@@ SGLang: efficient execution of structured language model programs | arXiv | https://arxiv.org/abs/2312.07104

## 105 Token budgets
~~ You get ten coins of pocket money a week. If you spend nine on Monday, the rest of the week is dull. A token budget gives every person and every task its own pocket money, so nobody spends it all.
A token budget sets how many tokens a request, user or tenant may use. It prevents runaway cost and keeps answers fast.

Split the context window: for example, 2,000 for instructions, 6,000 for documents, 4,000 for history, 1,000 for the answer. When something is too long, decide in advance what is cut: older history first, then the lowest-ranked chunks, never the instructions.

For users, set daily or monthly limits. Reserve an estimate before the call and correct it with the real usage after, so parallel requests cannot overspend together.

```python
reserve(user, est_in + max_out)       # atomic, fails if over the limit
resp = llm(...)
settle(user, reserved=est_in + max_out, actual=resp.usage.total)
```
!! Checking the budget only after the call. Fifty parallel requests all pass, and then the bill arrives.
>> Write the token budget for your RAG app and implement trimming in the chosen order.
?? Why reserve before the call?
- To get a cheaper rate
+ Because output length is unknown and requests run in parallel
- So the model writes more
== A later check comes too late. A reservation holds back the worst case and releases the rest.
@@ Budgets and rate limits | LiteLLM docs | https://docs.litellm.ai/docs/proxy/users
@@ Token counting | Claude docs | https://platform.claude.com/docs/en/build-with-claude/token-counting

## 106 Streaming replies
~~ A waiter brings the bread while the main meal cooks, so you don't mind waiting. Streaming replies bring the first words at once. You also need a plan for when the kitchen drops a plate halfway through.
In a system design, streaming touches each layer. The model server sends chunks, your backend passes them on, the proxy must not buffer, and the browser renders partial Markdown.

Plan for connection loss. If generation is tied to the connection, a refresh loses the answer. A sturdier design runs generation as a job, writes chunks to a log such as a Redis stream with sequence numbers, and lets the client reconnect from the last one it saw.

Long-lived connections change capacity planning: count open streams per server and not requests per second. Drain them before a deployment.
!! Waiting for the full answer in one middle layer, such as a logging middleware that reads the body. That turns off streaming for everyone behind it.
>> Trace a streamed token from model to screen in your stack. List each place that could buffer it.
?? A user refreshes in the middle of an answer. What allows the stream to continue?
- A longer timeout
+ Chunks stored with sequence numbers, separate from the connection
- WebSockets by themselves
== The new connection asks for everything after number n. The transport alone does not remember.
@@ EventSource | MDN Web Docs | https://developer.mozilla.org/en-US/docs/Web/API/EventSource
@@ Using readable streams | MDN Web Docs | https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams

## 107 Time to first token
~~ On a slide, the climb up the ladder is the wait before the fun. Time to first token is that climb: how long until the first word appears. A very long prompt is a very tall ladder.
Time to first token (TTFT) is how long the user looks at nothing. It is made up of network time, waiting in the queue, your own steps before the call (search, moderation), and prefill, which grows with prompt length.

To reduce it: shorten the prompt, use prefix caching, run retrieval and checks in parallel, choose a smaller model, avoid overloaded servers. Reasoning models may think for a long time before any visible text, so show progress.

Measure it at the user's end, by percentiles. The provider's figure does not include your own steps.
!! Three sequential calls (rewrite, search, rerank) before the answer starts. Each may be fast, and together they take two seconds.
>> Measure each phase before the first token in one app. Which could run in parallel or be left out?
?? The prompt grows from 1,000 to 50,000 tokens. What rises most?
+ Time to first token, because of prefill
- Time between tokens
- Output length
== The model processes the complete prompt before it can produce the first token.
@@ Prefill and decode for concurrent requests | Hugging Face | https://huggingface.co/blog/tngtech/llm-performance-prefill-decode-concurrent-requests
@@ Response times: the 3 important limits | Nielsen Norman Group | https://www.nngroup.com/articles/response-times-3-important-limits/

## 108 Throughput, latency
~~ A sports car takes two people very fast. A bus takes fifty, but slower. Latency is how long your own trip takes. Throughput is how many people arrive in an hour. Filling the bus helps one and hurts the other.
Latency is how long one request takes. Throughput is how much the system completes per second. Batching ties them together: larger batches use the GPU better, and each user waits a little longer.

For LLMs, look at TTFT, time per output token (TPOT) and total tokens per second. A rough estimate for one request is TTFT + output tokens x TPOT.

```text
TTFT 0.4 s, TPOT 20 ms, 300 tokens -> 0.4 + 6.0 = 6.4 s
```
Load matters more than people expect. As utilisation nears 100%, waiting times shoot up, so plan for headroom. Little's law helps: requests in progress = arrival rate x time per request.
!! Quoting tokens per second without saying for whom. 5,000 per second for the server may be 15 per second for each user.
>> With 5 requests per second and 6.4 seconds each, how many are in progress at once?
?? You double the batch size. What usually happens?
- Both get better
+ Total throughput rises and each request gets slower
- Nothing changes
== The GPU is better used, and each step has more work to do.
@@ Little's law | Wikipedia | https://en.wikipedia.org/wiki/Little%27s_law
@@ Benchmark CLI and its metrics | vLLM docs | https://docs.vllm.ai/en/latest/benchmarking/cli/

## 109 LLM gateway
~~ In a big building, everyone goes through the front desk. The desk checks who you are, writes it down and sends you to the right room. An LLM gateway is the front desk for every AI request your company makes.
A gateway is one service between your apps and all model providers. It gives a single API and handles keys, routing, fallbacks, caching, limits, logging and cost in one place, so that ten teams do not build it ten times.

LiteLLM and Portkey are well-known options, and cloud vendors offer their own. Starting with a thin internal wrapper is fine as well.

The gateway is on the path of every request, so it must be highly available, add only a few milliseconds and pass streams through. Give each team its own virtual key, with budget and allowed models, and keep provider keys inside.
!! Hiding differences between models completely. Features such as caching markers and reasoning settings vary, so allow provider-specific options through.
>> Sketch the path of a request through a gateway: auth, budget, cache, route, call, fallback, log.
?? What is the main new risk of a gateway?
- Models give worse answers
+ It becomes a single point of failure for all AI features
- Prompts become longer
== Run several instances, keep it stateless, and plan what happens when it is down.
@@ LiteLLM proxy: getting started | LiteLLM docs | https://docs.litellm.ai/docs/simple_proxy
@@ AI Gateway | Cloudflare docs | https://developers.cloudflare.com/ai-gateway/

## 110 Provider rate limits
~~ The ice cream van can only make so many cones a minute. If your whole school runs over at once, some get told "come back soon". So you line up, take turns, and let the ones who are in a hurry go first.
Providers limit requests per minute (RPM) and tokens per minute (TPM), often separately for input and output. You can hit the token limit with only a few large requests.

Read the headers with the remaining allowance and slow down before you get a `429`. Put a central limiter in front, shared by all your servers, and queue what does not fit. Give interactive users priority over batch jobs, or a nightly import will block live chat.

If limits keep being a problem: shorten prompts, use caching (cached tokens sometimes do not count), move offline work to a batch API, spread load over regions or providers, or ask for a higher tier.
!! Each server limiting itself without knowing about the others. Ten servers with "50 per minute" send 500.
>> Work out the maximum requests per minute with 400,000 TPM and 3,500 tokens per request.
?? You are far under the RPM limit and still get 429. Why?
- The API key is invalid
+ You have used up the token limit
- The model does not exist
== Both limits apply on their own. Few long prompts are enough to reach TPM.
@@ Rate limits | Claude docs | https://platform.claude.com/docs/en/api/rate-limits
@@ Transient fault handling | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/best-practices/transient-faults

## 111 Batch inference
~~ You could wash one sock at a time, or wait until the basket is full and wash them all together. Batch inference is the full basket. It is cheaper, but don't use it if you need that sock right now.
Work nobody is waiting for, such as classifying a million old tickets, embedding an archive or running evals, belongs in a batch. Many providers have a batch API with results within 24 hours at about half the price and separate limits. On your own GPUs, large batches make the best use of the hardware.

Give every item an id, because results may come in any order. Expect some to fail and retry only those. Save progress so a restart does not begin at zero.

Try 100 items first. An error in the prompt multiplied by a million is expensive.
!! Assuming results arrive in the order you sent them. Match them by id.
>> List the model calls in a product you know. Which could wait an hour? Work out the saving at half price.
?? Which job should go in a batch?
- Answering a live chat
+ Re-tagging 500,000 archived documents
- Fraud check during payment
== Nobody is waiting for a single result, so you trade speed for price.
@@ Batch processing | Claude docs | https://platform.claude.com/docs/en/build-with-claude/batch-processing
@@ Offline inference | vLLM docs | https://docs.vllm.ai/en/latest/serving/offline_inference/

## 112 Async pipelines
~~ Making a pizza has stations: dough, sauce, cheese, oven. Each does its bit and passes it on. If the oven is slow, pizzas wait in line there and nobody else has to stop. An async pipeline is a kitchen like that.
A model call is mostly waiting. With asynchronous code, one process handles hundreds at the same time. Run independent steps together and limit concurrency with a semaphore, so you do not overwhelm the provider.

```python
sem = asyncio.Semaphore(20)
async def one(doc):
    async with sem:
        return await asyncio.wait_for(summarise(doc), timeout=60)
results = await asyncio.gather(*map(one, docs), return_exceptions=True)
```
For work with several stages (parse, chunk, embed, store), put queues in between. Each stage scales on its own, and a slow one shows up as a growing queue. Bounded queues give back pressure: the first stage slows down when the last cannot keep up.
!! One blocking call, such as `requests.get` or `time.sleep`, inside async code. It stops the entire event loop.
>> Process 50 fake calls of one second each, first in sequence, then with a limit of 10. Compare times.
?? 100 calls of 2 seconds with a semaphore of 20 take roughly how long?
- 200 seconds
+ 10 seconds
- 2 seconds
== 100 / 20 = 5 rounds of 2 seconds each.
@@ Pipes and Filters pattern | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/patterns/pipes-and-filters
@@ What do you mean by "event-driven"? | Martin Fowler | https://martinfowler.com/articles/201701-event-driven.html

## 113 Multi-tenant design
~~ In a block of flats everyone shares the roof and the lift, but each family has its own front door and key. A multi-tenant app is shared by many companies, and nobody may ever wander into the wrong flat.
Several customers share one system, and none may see, slow down or pay for another. Tenants need isolation in data, performance and cost.

For data, choose between shared tables with a `tenant_id`, a separate schema, or a separate database. More separation means more effort and stronger guarantees. With shared tables, use row-level security so that a forgotten filter returns nothing.

AI adds extra places: vector search, semantic cache, agent memory, traces, fine-tuned models and eval data. All need the tenant in the key. Limit requests and tokens per tenant so that one large customer does not use up everything.
!! Taking `tenant_id` from the request body or from a model's tool arguments. Take it from the verified login.
>> List every store in an AI product (tables, vectors, cache, logs, files) and how each is separated by tenant.
?? Where should the tenant id for a vector search come from?
- The model's tool arguments
+ The authenticated session on the server
- The user's message
== The other two can be influenced by users or by injected text.
@@ Architect multitenant solutions on Azure | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/overview
@@ Row security policies | PostgreSQL docs | https://www.postgresql.org/docs/current/ddl-rowsecurity.html

## 114 RAG vs fine-tuning
~~ Do you need to know today's football scores, or how to kick a ball? For scores you look them up. That is RAG. For kicking you practise. That is fine-tuning. Looking up gives facts, and practice changes how you do things.
RAG changes what the model knows at the moment. Fine-tuning changes how it behaves. The useful question is: when it fails, does it lack information or skill?

If it lacks facts, or facts change, need citations or depend on permissions, use RAG. If it has all the facts in the prompt and still gets style, format or a specialised judgement wrong, and examples in the prompt do not help, consider fine-tuning.

The two combine well: a tuned model that is good at using retrieved text. Consider operating costs too. RAG needs an index that is kept up to date. Fine-tuning needs data, training, hosting and a repeat with each new base model.
!! Fine-tuning on internal documents and hoping that access rights survive. Anything in the weights is available to all users.
>> Run the simple test: paste the perfect context by hand. If the answer is now right, you need better retrieval.
?? With the ideal document in the prompt, the answer is still in the wrong style. What next?
- A better vector database
+ Clearer instructions and examples, then maybe fine-tuning
- More documents
== The information was there, so the gap is in behaviour.
@@ Fine-tuning or retrieval? Comparing knowledge injection in LLMs | arXiv | https://arxiv.org/abs/2312.05934
@@ RAG vs fine-tuning: pipelines, tradeoffs, and a case study on agriculture | arXiv | https://arxiv.org/abs/2401.08406

## 115 Context management
~~ Your school bag gets heavier each week with old papers. By June you can't find your homework. Context management is emptying the bag often: keep today's work, file the rest, throw out the rubbish.
In production, context is a resource you manage by policy. Decide for each part (instructions, tools, memory, documents, history) its maximum size, priority and what happens when it overflows ([[105]]).

Build it in one place in your code, as a function that takes the state and returns the messages. Then you can test it, log it and change it. If text is added in ten places, nobody knows what the model sees.

Track its size over time. A slow rise from 5,000 to 40,000 tokens is common, and makes answers slower, more expensive and often worse.
!! Relying on a large window to avoid the topic. It hides the problem until the invoice and the latency show it.
>> Write a `build_context(state, budget)` function and a test proving that instructions are never cut.
?? What is the benefit of a single function that builds the context?
- It makes the model faster
+ You can test, log and reason about exactly what the model receives
- It removes the need for a budget
== Most odd model behaviour becomes clear once you read the real context.
@@ Context rot | Chroma | https://research.trychroma.com/context-rot
@@ Context editing | Claude docs | https://platform.claude.com/docs/en/build-with-claude/context-editing

## 116 Queue-based agents
~~ At the dentist you take a number and sit down. If one dentist goes home ill, another calls your number. Queue-based agents work that way, so a long job isn't lost if one computer stops.
An agent that works for ten minutes cannot live in a web request. Put the task on a queue, let a worker run it, save state after every step ([[74]]) and report progress through events.

This gives you retries, scaling by queue length, limits per tenant and survival of deployments. Durable workflow engines such as Temporal go further: they record each step and continue at the same point after a crash, even if it waits for days on an approval.

Think about duplicates (two workers with the same task need a lock or lease), cancellation by the user, and a maximum runtime.
!! A visibility timeout shorter than the task. The queue assumes the worker is dead and gives the task to a second one. Extend it with a heartbeat.
>> Draw the states of an agent task from `queued` to `done`, including waiting for approval, cancelled and failed.
?? A task takes 10 minutes, the queue's visibility timeout is 5 minutes, and no heartbeat. What happens?
- The task is cancelled
+ A second worker starts the same task
- Nothing
== After five minutes the message becomes visible again, though the first worker is still busy.
@@ What is durable execution? | Temporal | https://temporal.io/blog/what-is-durable-execution
@@ Asynchronous Request-Reply pattern | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/patterns/asynchronous-request-reply

## 117 Idempotent tools
~~ You ask your brother to feed the fish. He can't remember if he did, so he checks the note on the tank first. That way the fish gets one dinner, not three. Agents forget and repeat, so their tools need a note on the tank.
Agents repeat calls: after a timeout, after a resume, or because the model is unsure whether it worked. For reading this is harmless. For `send_email` or `create_order` it is not.

Give each action a key derived from the task and its content, created by your code and not the model. The tool checks the key and returns the first result on a repeat. Where possible, use operations that set a state ("status = cancelled") and not ones that add ("subtract 10").

```python
def call_tool(run_id, step, name, args):
    key = sha256(f"{run_id}:{step}:{name}".encode()).hexdigest()
    if (saved := results.get(key)): return saved
    return results.put(key, TOOLS[name](**args, idempotency_key=key))
```
!! Answering a duplicate with an error. The model thinks it failed and tries something else. Return the original result.
>> Make a `create_event` tool idempotent, and call it twice with the same key.
?? What should a tool return on a repeated call with the same key?
- "Error: duplicate"
+ The result of the first call
- Nothing
== To the caller, it should look as if the action succeeded once, which is the truth.
@@ Idempotent requests | Stripe docs | https://docs.stripe.com/api/idempotent_requests
@@ Tools and annotations | MCP specification | https://modelcontextprotocol.io/specification/2025-06-18/server/tools

## 118 Observability
~~ A doctor asks where it hurts, takes your temperature and looks at your notes. With all three they can work out what is wrong. Observability gives you logs, metrics and traces so you can work out what is wrong with your AI.
Observability means being able to answer new questions about your system from the outside. For LLM systems, the usual logs, metrics and traces are joined by quality: a call can return `200` in a second and still be wrong.

Watch four groups. Health: errors, timeouts, rate limits. Speed: TTFT and total time by percentile. Cost: tokens and money by feature and tenant. Quality: online evals, feedback, share of refusals, format errors.

Break each down by model, prompt version and feature, so that you see what a change did. Alert on a few symptoms, and use traces to look for causes.
!! A dashboard with forty charts and nobody who looks. Begin with one page that answers "is it healthy right now?"
>> Design that page for an AI feature with at most six figures. Note a normal range for each.
?? All HTTP metrics are green, but users complain about nonsense answers. What is missing?
- More servers
+ Quality signals such as online evals and feedback
- A shorter timeout
== Technical success and good answers are two different things. You have to measure both.
@@ An introduction to observability for LLM-based applications | OpenTelemetry blog | https://opentelemetry.io/blog/2024/llm-observability/
@@ Inside the LLM call: GenAI observability with OpenTelemetry | OpenTelemetry blog | https://opentelemetry.io/blog/2026/genai-observability/

## 119 Cost per request
~~ A lemonade stand needs to know what one cup costs: lemons, sugar, the cup, plus the ones you spill. If a cup costs more than you sell it for, selling more only makes things worse. Do the same sum for each AI answer.
You can only control what you can attribute. Calculate the cost for each call from the reported usage and a price table, and store it with feature, tenant, model and prompt version.

Then add up by task. One user question may cause a rewrite, embedding, reranking, an answer, a judge and two retries. The total, compared with what the task is worth or what the customer pays, tells you whether the product works economically.

Look at the distribution. Often a few percent of requests cause most of the cost: huge attachments or agents in a loop.
!! Updating the price table by overwriting it. Old costs then change too. Save prices with a valid-from date, or store the amount at the time of the call.
>> Work out the cost of one complete task in your RAG app, including all supporting calls.
?? Average cost is fine, but the monthly bill doubles. Where do you look first?
- The cheapest feature
+ The most expensive 1% of requests, and growth in volume
- The colour of the dashboard
== Cost has a long tail. Averages hide loops and oversized inputs.
@@ Pricing | Claude docs | https://platform.claude.com/docs/en/about-claude/pricing
@@ Unit economics | FinOps Foundation | https://www.finops.org/framework/capabilities/unit-economics/

## 120 Cost optimization
~~ To make pocket money last, first look at where it goes. Maybe most of it is on sweets. Then buy smaller packs and share. Saving on AI is the same: measure first, then cut the biggest thing, and check the answers are still good.
Measure first, then work in order of effect. Remove needless calls. Shorten and cache the input. Choose a smaller model for simple steps. Limit output. Move offline work to batch. Self-host only when volume justifies it.

After each step run the evals. Saving 60% while quality falls by 10% may be a bad trade, and you want to know that before customers do.

```text
100k requests/day, 6,000 in + 300 out, $1 in / $5 out per million
input  $600/day   output $150/day
90% of input cached at 10% of the price -> input $114/day
```
In this example the prompt is the lever. Shorter answers would hardly matter.
!! Optimising a feature that makes up 3% of the bill, because it is easy. Sort by cost and begin at the top.
>> Check the arithmetic above. Then calculate it with your own numbers.
?? Input is 80% of the cost and much of it is the same each time. First step?
- Ask for shorter answers
+ Order the prompt so the stable part can be cached
- Buy a GPU
== It targets the biggest share, needs little work and does not change the answers.
@@ FrugalGPT: using LLMs while reducing cost | arXiv | https://arxiv.org/abs/2305.05176
@@ What we've learned from a year of building with LLMs | Applied LLMs | https://applied-llms.org/

# Capstone: Mini LLM gateway with router, cache and fallback
Build a gateway that takes one request format and picks a model, serves repeated questions from a cache, and switches to another provider in an outage.
- [ ] Simple and complex requests go to different models
- [ ] The second identical request comes from the cache, and tenants never share entries
- [ ] If the first provider fails, the second one answers
- [ ] After repeated failures the circuit breaker skips the provider, then tries again later
- [ ] A 400 error does not trigger a fallback
- [ ] Each call logs model, latency, tokens, cost and whether the cache was hit
- [ ] Next step: put it behind HTTP with streaming and a budget per tenant
file: capstones/gateway.py
