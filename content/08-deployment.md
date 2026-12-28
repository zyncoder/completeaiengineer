# Deployment & Inference
Serving models yourself, releasing them safely, and knowing what each thousand requests costs.

## 141 API vs self-hosting
~~ You can take a taxi or buy a car. A taxi is easy and you only pay per trip. A car costs a lot up front, needs looking after, and only makes sense if you drive a lot. An AI service is the taxi. Running your own AI is the car.
An API gives you the strongest models at once, without operations, paid by use. Self-hosting an open model gives control over data, version and customisation, with fixed costs and work for your team.

Reasons to self-host: data must not leave your environment, steady high volume, a tuned small model for a narrow task, very low latency on site, or no connection at all. Reasons against: varying load, need for top quality, no one to run GPUs at night.

A middle way is hosted open models, billed by token. Many teams combine them: an API for hard tasks, their own small model for the bulk.
!! Comparing only the token price with the GPU price. Add idle time, redundancy, engineering hours and on-call.
>> Write down three facts about your use case that would decide this: volume, data rules, quality needed.
?? 2,000 requests a day, irregular, high quality needed. What fits?
+ An API
- Two dedicated GPUs around the clock
- Training your own model
== The volume is small and uneven. Dedicated GPUs would stand idle most of the time.
@@ Inference Endpoints: dedicated model hosting | Hugging Face | https://huggingface.co/docs/inference-endpoints/index
@@ A cost-benefit analysis of on-premise LLM deployment | arXiv | https://arxiv.org/abs/2509.18101

## 142 vLLM
~~ A baker with one small oven could bake one loaf at a time, or fit many loaves in cleverly and never leave a gap. vLLM is the clever way of filling the oven, so one computer can answer lots of people at once.
vLLM is a widely used open server for LLM inference. It gets high throughput from continuous batching ([[143]]) and PagedAttention ([[144]]), and offers an API compatible with OpenAI's, so existing clients work with a new base URL.

```bash
vllm serve Qwen/Qwen2.5-7B-Instruct \
  --max-model-len 8192 --gpu-memory-utilization 0.90

curl localhost:8000/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"Qwen/Qwen2.5-7B-Instruct","messages":[{"role":"user","content":"Hi"}]}'
```
It takes most of the GPU memory at startup on purpose: whatever the weights leave free becomes KV cache. Important settings are the maximum length, the number of parallel sequences and tensor parallelism for several GPUs. SGLang and TensorRT-LLM are alternatives.
!! Allowing the model's full context length when your prompts are short. A few very long requests can crowd out everyone else.
>> Serve a small model on a GPU, rented by the hour if needed, and point an OpenAI-compatible client at it.
?? vLLM occupies 90% of GPU memory with no requests. Is this an error?
- Yes, a memory leak
+ No, it reserves memory for the KV cache
- Yes, the model is too large
== The reservation is deliberate and set by `--gpu-memory-utilization`.
@@ Quickstart | vLLM docs | https://docs.vllm.ai/en/latest/getting_started/quickstart/
@@ Architecture overview | vLLM docs | https://docs.vllm.ai/en/latest/design/arch_overview/

## 143 Continuous batching
~~ On a ski lift, a seat is filled the moment someone hops off. Nobody waits for the whole lift to empty. Continuous batching fills each empty seat right away, so short answers don't wait for long ones.
A GPU is efficient when it processes many requests at once. With static batching, everybody waits until the longest answer is finished. If one user wants 20 tokens and another 2,000, the first slot stands idle for a long time.

Continuous batching decides at every step. As soon as one sequence is finished, its place goes to the next waiting request. That raises throughput several times over with varied lengths, and shortens the wait.

A long prefill can briefly hold up the others. Servers therefore split long prompts into chunks (chunked prefill), or run prefill and decoding on separate GPUs.
!! Collecting requests in your own app before sending them to vLLM. The server does this better. Send them straight away and in parallel.
>> Draw a timeline with four requests of 2, 8, 3 and 5 steps and two slots, with static and continuous batching.
?? What is the advantage over static batching?
- Higher accuracy
+ Freed places are refilled at once, without waiting for the longest answer
- Less memory for weights
== Idle time in the batch disappears, so the GPU is better used.
@@ How continuous batching enables 23x throughput in LLM inference | Anyscale | https://www.anyscale.com/blog/continuous-batching-llm-inference
@@ Continuous batching from first principles | Hugging Face | https://huggingface.co/blog/continuous_batching

## 144 PagedAttention
~~ Booking a whole row at the cinema in case your friends come leaves lots of empty seats. It is better to take seats one by one as people arrive, even if they are not side by side. PagedAttention does that with the AI's memory.
The KV cache of a request grows with every token, and nobody knows its final length. Early systems reserved the maximum for each one, wasting much of the memory.

PagedAttention borrows from operating systems. The cache is split into small blocks of a fixed size, allocated as needed, with a table that maps them. They need not be adjacent. Waste falls to the last, partly filled block, so many more requests fit at once.

Blocks can also be shared: requests with the same prefix use the same ones, and copy only when they diverge. If memory runs out, requests are paused and recalculated later, which shows up as sudden latency.
!! Ignoring preemption warnings in the vLLM log. They mean too many sequences for the memory. Lower concurrency or length.
>> 8,192 tokens are reserved and 600 used. Work out the waste. Then with blocks of 16 tokens.
?? What does PagedAttention mainly improve?
- The quality of attention
+ Use of memory for the KV cache, and so the number of parallel requests
- Loading time of the weights
== The result of attention stays the same. Only where the values are stored changes.
@@ Efficient memory management for LLM serving with PagedAttention | arXiv | https://arxiv.org/abs/2309.06180
@@ Memory paging | Wikipedia | https://en.wikipedia.org/wiki/Memory_paging

## 145 INT8 / 4-bit
~~ A photo with sixteen million colours looks lovely but is huge. With 256 colours it still looks good. With only 16 you may spot the difference. INT8 is like the 256-colour photo and 4-bit is like the 16-colour one, so look closely before you use it.
In practice you choose a format to suit your hardware and server. For GPUs, AWQ and GPTQ are common at 4-bit, FP8 or INT8 at 8-bit. GGUF is for llama.cpp ([[146]]). Many models are available ready quantised.

8-bit halves memory at little loss and is a good default. 4-bit makes a model fit that otherwise would not, or leaves room for more KV cache. Methods such as AWQ and GPTQ use sample data to protect the important weights, so results are better than simple rounding.

Often a larger model at 4-bit beats a smaller one at 16-bit with the same memory. Compare on your own evals. The basics are in [[39]].
!! Assuming that 4-bit is always faster. If your GPU or server has no optimised kernels for the format, it can be slower. Measure.
>> Compare the same model at 16-bit and 4-bit on 50 of your cases: quality, tokens per second, memory.
?? You have 24 GB. Which option fits, leaving room for the KV cache?
- 13B at 16-bit (26 GB)
+ 13B at 8-bit (13 GB)
- 70B at 4-bit (35 GB)
== The first and third do not even fit their weights. The second leaves about 10 GB for the cache and overhead.
@@ Making LLMs even more accessible with 4-bit quantization | Hugging Face | https://huggingface.co/blog/4bit-transformers-bitsandbytes
@@ AWQ: activation-aware weight quantization | arXiv | https://arxiv.org/abs/2306.00978

## 146 GGUF, local models
~~ Some games need the internet, and some come on a cartridge you just plug in. A GGUF file is a cartridge with a whole AI on it. You can run it on your own laptop, even on a plane.
llama.cpp runs LLMs on ordinary computers, including CPU only and Apple Silicon. GGUF is its file format: one file with weights, tokenizer and metadata. Ollama and LM Studio build on it and make it simple.

Names such as `Q4_K_M` give the quantisation: about 4 bits, K-method, medium size. This is a common starting point. `Q8_0` is close to the original, `Q2` loses a lot.

```bash
ollama run llama3.2
curl localhost:11434/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"llama3.2","messages":[{"role":"user","content":"Namaste"}]}'
```
Good for development, privacy and offline use. For many simultaneous users, vLLM on a GPU scales much better.
!! Default context length. Ollama uses a limited one, and long prompts are cut without a clear error. Set it explicitly.
>> Run a small model on your computer. Measure tokens per second for two quantisations.
?? You serve 200 simultaneous users. Which one?
- Ollama on a laptop
+ vLLM on a GPU server
- LM Studio
== llama.cpp is built for few users on varied hardware, vLLM for high parallel throughput.
@@ GGUF | Hugging Face | https://huggingface.co/docs/hub/gguf
@@ llama.cpp README | GitHub | https://github.com/ggml-org/llama.cpp

## 147 GPU types, memory
~~ A workbench has to hold the model you are building and leave space for the bits you are using. GPU memory is the workbench. The AI takes up most of it, and every long chat needs a bit more room.
Two numbers matter most for LLMs. Memory (VRAM) decides what fits. Memory bandwidth largely decides how fast tokens are generated, because all weights are read for each step. Compute matters more in prefill and with large batches.

```text
needed  ~ weights + KV cache x parallel requests + 10-20% overhead
max tokens/s, one user  ~ bandwidth / size of weights
```
A 24 GB card suits models up to about 13B at 8-bit. Data centre cards such as the A100 and H100 (up to 80 GB) take larger models and offer fast links between GPUs. A 70B model at 16-bit needs about 140 GB, so several cards.

Before you buy, rent by the hour and measure with your own load.
!! Choosing a card by compute (FLOPS). For generation, bandwidth is usually the bottleneck.
>> Work out the need for an 8B model at 16-bit with 20 users and 1 GB of KV cache each.
?? Card A has twice the compute, card B twice the memory bandwidth. Which generates faster for one user?
- A
+ B
- Both the same
== For a single stream, reading the weights from memory is the limit.
@@ Model memory estimator | Hugging Face | https://huggingface.co/docs/accelerate/usage_guides/model_size_estimator
@@ Optimizing LLMs for speed and memory | Hugging Face | https://huggingface.co/docs/transformers/llm_tutorial_optimization

## 148 GPU vs API cost
~~ A bouncy castle costs the same to rent whether two children or fifty turn up. With two, it is cheaper to pay for a go at the fair. A GPU is the castle, so it only saves money if you keep it busy.
An API charges per token, a GPU per hour, whether or not it is working. So the deciding factor is utilisation.

```text
GPU $2.50/hour, 1,500 output tokens/s at full load
100% use: 5.4M tokens/hour -> $0.46 per million
 10% use: 0.54M tokens/hour -> $4.63 per million
```
Compare with the price of a model of similar quality, and include input tokens. Add a second GPU for reliability, storage, monitoring and staff. Often a break-even is reached only with steady load around the clock.

Do the calculation again every few months. Prices for both are changing quickly.
!! Using the peak throughput from a benchmark. Your prompts, lengths and breaks at night give a much lower figure.
>> Put your own numbers into the calculation. At what utilisation does your own GPU pay off?
?? What affects the cost per token of your own GPU most?
- The programming language
+ Its utilisation
- The name of the model
== Costs per hour are fixed. The more tokens you produce, the less each costs.
@@ LLM inference economics from first principles | Tensor Economics | https://www.tensoreconomics.com/p/llm-inference-economics-from-first
@@ GPU pricing | Modal | https://modal.com/pricing

## 149 Autoscaling
~~ When the queue at the shop gets long, they open another till. When it is quiet, they close one. The trick is to look at the length of the queue, not how sweaty the cashier is. For AI servers that means counting waiting requests.
Load varies, and idle GPUs are expensive. Autoscaling changes the number of replicas to match. CPU use is a poor signal here. Even GPU utilisation misleads, as it is often at 100% with only a few requests.

Better signals: number of waiting requests, running sequences per replica, KV cache usage or TTFT. On Kubernetes, KEDA can scale by such metrics from Prometheus.

A new GPU replica often takes minutes ([[150]]). So scale up early, scale down slowly, keep a minimum, and use a queue for the gap. With regular patterns, scale by schedule ahead of time.
!! Scaling down while answers are still running. Let the replica finish its streams first, with a sufficiently long grace period.
>> Define signal, threshold, minimum, maximum and waiting times for scaling one service.
?? Which signal is best for scaling an LLM server?
- CPU use
+ Length of the request queue
- Number of deployments
== It shows directly that demand exceeds capacity, before users feel it.
@@ Horizontal Pod autoscaling | Kubernetes docs | https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/
@@ Production metrics | vLLM docs | https://docs.vllm.ai/en/latest/usage/metrics/

## 150 Cold starts
~~ On a frosty morning the car takes ages to start. Once it is warm, it goes straight away. A cold start is the wait while a sleeping AI server wakes up and lifts its huge model into place.
Before a new GPU instance answers, a machine must be found, the container image loaded (often 10 GB), the weights loaded (many more), and the server warmed up. Altogether that can take from under a minute to over ten.

Shorten it step by step: small images, weights on a fast local disk or a shared volume rather than downloaded each time, `safetensors` for quick loading, keeping one instance warm, restoring from a memory snapshot where the platform supports it.

Measure each phase. Often the download is the biggest part, and not the thing people optimise.
!! Reporting ready as soon as the process starts. Traffic then reaches a server without a model. The readiness check should run one real, short generation.
>> Estimate the time to load 16 GB over a 1 Gbit/s network, and from a disk with 3 GB/s.
?? How long does it take to download 16 GB at 1 Gbit/s?
- About 16 seconds
+ About 2 minutes
- About 20 minutes
== 16 GB is 128 Gbit, so 128 seconds at full speed. From a fast local disk it is about 5 seconds.
@@ High-performance LLM inference | Modal docs | https://modal.com/docs/guide/high-performance-llm-inference
@@ ServerlessLLM: low-latency serverless inference for LLMs | arXiv | https://arxiv.org/abs/2401.14351

## 151 Serverless inference
~~ You don't keep a fire engine in your garden just in case. You call one when you need it, and it goes away after. Serverless inference gives you a big computer only while you are using it.
Serverless GPU platforms such as Modal and RunPod start your container on demand, bill by the second and scale to zero. You bring the code and the model, they bring the machines.

It fits irregular load, batch jobs, experiments and rarely used models. The price per second is higher than for a rented machine, and cold starts add waiting time. From a certain utilisation, a dedicated GPU is cheaper.

Hosted model APIs, billed by token, are also called serverless. There you do not even deal with a container, but choose from the models on offer.
!! Using scale to zero for a live chat. The first user in the morning waits for minutes. Keep one instance warm, or use an API.
>> Work out at how many hours per day a dedicated GPU at $2/hour beats serverless at $4/hour.
?? Which load fits serverless GPUs best?
- Steady, high load all day
+ A few short bursts per day
- Chat with strict response times all night
== You do not pay for the hours in between. With steady load, the higher unit price dominates.
@@ Inference Providers | Hugging Face | https://huggingface.co/docs/inference-providers/index
@@ Workers AI | Cloudflare docs | https://developers.cloudflare.com/workers-ai/

## 152 Speculative decoding
~~ A little brother quickly guesses the next few words of a story, and the big sister checks them all at a glance. When he is right, they save time. When he is wrong, she fixes it. The story comes out the same as if she did it alone.
A large model generates one token per step, and the GPU is mostly waiting for memory. Speculative decoding uses this: a small draft model quickly suggests several tokens, and the large one checks them all in one step. Matching ones are kept, and from the first mismatch the large model's own choice counts.

With the right acceptance rule, the output follows the same distribution as the large model alone. So you gain speed without losing quality.

It depends on the acceptance rate. Predictable text such as code or JSON gains most. Variants do without a separate model: Medusa and EAGLE add extra heads, and n-gram lookup copies from the prompt.
!! Turning it on for a server at full load. If the GPU is already busy with large batches, the extra work can lower throughput.
>> Four tokens are suggested, and on average three are accepted. How many tokens per step of the large model?
?? What happens to quality with correct speculative decoding?
- It falls to the level of the small model
+ It stays that of the large model
- It rises
== Every token is checked by the large model. The draft only saves time.
@@ Fast inference from transformers via speculative decoding | arXiv | https://arxiv.org/abs/2211.17192
@@ Assisted generation | Hugging Face | https://huggingface.co/blog/assisted-generation

## 153 Model versioning
~~ Every library book has a number, so you can ask for that exact one. If you only say "the newest one", you may get a surprise. Give each model a number, and write down what it was made from.
In production you must be able to say exactly which model gave an answer. A version is more than the weights: base model, adapter, quantisation, tokenizer, chat template, server version, settings, prompt.

A registry such as MLflow or the Hugging Face Hub stores versions with origin, training data, eval results and status (test, production, retired). Refer to a fixed commit or hash and not to "latest".

With APIs, use dated model names where available and plan for retirement: providers switch old models off. Keep your evals ready so that a change takes days and not months.
!! Loading `main` from the Hub at every start. If the author changes it, your behaviour changes without a deployment.
>> Write a manifest for one model in use, with everything needed to build it identically again.
?? Weights are the same, the chat template changed. Is it a new version?
- No, the weights are what count
+ Yes, behaviour can change significantly
- Only with fine-tuned models
== The template decides how messages reach the model. A wrong one noticeably lowers quality.
@@ Model registry | MLflow docs | https://mlflow.org/docs/latest/ml/model-registry/
@@ Model cards | Hugging Face | https://huggingface.co/docs/hub/model-cards

## 154 Canary releases
~~ Before everyone eats the new stew, one person has a small spoonful. If they pull a face, you stop. A canary release gives the new version to a few people first and watches carefully before giving it to everyone.
In a canary release a small share of traffic gets the new version, say 1%, then 5%, 25%, 100%. At every stage you compare it with the old one and stop when something gets worse.

Decide in advance on metrics, thresholds and duration: error rate, p95 latency, cost, format errors, refusals, online evals, user feedback. Quality signals need more data than technical ones, so let the stages run long enough.

Keep each user on the same version. Keep the old one ready so that going back takes seconds, by changing a weight in the gateway and not by a new deployment.

```yaml
routes:
  - { model: assistant@22, weight: 95 }
  - { model: assistant@23, weight: 5 }
```
!! Watching only error rates. A worse model returns `200` too.
>> Write a rollout plan with four stages, a duration and a stop condition for each.
?? The canary has the same error rate, and users rephrase their question twice as often. What do you do?
- Continue, technically all is well
+ Stop and look at the answers
- Turn off the metric
== Repeated questions suggest worse answers, which HTTP codes do not show.
@@ Canary release | Martin Fowler | https://martinfowler.com/bliki/CanaryRelease.html
@@ Canarying releases | Google SRE Workbook | https://sre.google/workbook/canarying-releases/

## 155 Shadow traffic
~~ A trainee pilot sits in a pretend cockpit and copies everything the real pilot does. Nobody's safety depends on the trainee, but you can see if they would have flown well. Shadow traffic is that practice for a new model.
In shadow mode the new version gets a copy of real requests, and its answers are only recorded. Users see nothing of it. So you test under real conditions without risk to them.

You find out about latency under real load, errors with unusual inputs, and differences in answers, which a judge can compare in pairs ([[84]]). What you do not see is how users react to the new answers. For that you need a canary or an A/B test.

It costs twice as much, so take a sample. Copy the request asynchronously, so that a slow shadow does not slow down the original.
!! A shadow agent with real tools. It would send every email twice. Replace writing tools with dummies.
>> Plan a shadow test for a change of model: share, duration, comparison, and what happens with tools.
?? What can a shadow test not show?
- The latency of the new version
+ How users react to its answers
- Errors with real inputs
== Nobody sees the answers, so there is no reaction to measure.
@@ Dark launching | Martin Fowler | https://martinfowler.com/bliki/DarkLaunching.html
@@ Deploy shadow ML models in Amazon SageMaker | AWS Machine Learning Blog | https://aws.amazon.com/blogs/machine-learning/deploy-shadow-ml-models-in-amazon-sagemaker/

## 156 Drift monitoring
~~ Your shoes fit in January. By summer your feet have grown and they pinch, though the shoes never changed. The world drifts like that too, and people start asking new things, so keep checking that your AI still fits.
A system can get worse without anyone changing it. Inputs change (new products, new languages, other customers), the world changes (documents become outdated), or the provider alters a model behind the same name.

Look for shifts: topics and length of requests, share of "not found", scores from retrieval, format errors, judge scores over time. Compare each week with a reference period. In addition run a small, fixed eval set every day. If its result changes, it was the system and not the users.

React by cause: add documents, extend the eval set, adjust the prompt, fix the model version.
!! An alarm for every statistical shift. Users ask different things on Monday than on Sunday. Alert when quality is affected.
>> Choose five signals for your app and note a normal range for each.
?? The fixed daily eval set suddenly falls, without a deployment. What is likely?
- Users ask different questions
+ The model or a dependency has changed
- The set has grown
== The inputs are constant, so the change must be in the system.
@@ What is data drift in ML? | Evidently AI | https://www.evidentlyai.com/ml-in-production/data-drift
@@ How is ChatGPT's behavior changing over time? | arXiv | https://arxiv.org/abs/2307.09009

## 157 Latency SLOs
~~ "The bus usually comes in five minutes" sounds nice, but not if you are the one who waits an hour. An SLO is a clear promise such as "95 out of 100 buses come within ten minutes", and you keep count of the late ones.
A service level objective is a measurable promise you set for yourselves: "95% of chats show the first token within 1.5 seconds, over 28 days". It replaces the discussion about whether something is fast enough.

For LLM features, split it up: TTFT for responsiveness, time per token for reading flow, total time for calls without streaming. A total time without regard to length is misleading, since long answers naturally take longer.

What is left up to 100% is the error budget. When it is used up, stability comes before new features. Set the goal by what users need and what you now achieve, then divide it among the parts: 100 ms network, 300 ms search, 900 ms model.
!! A goal of 100%. It leaves no room for changes and costs a great deal for something users do not notice.
>> Write two SLOs for a chat and divide the time budget among the steps.
?? SLO: 95% under 1.5 s. This month it was 97%. What does this mean?
- Goal missed
+ Goal met, with budget left for riskier changes
- The goal must be raised to 99.9% at once
== Slow requests up to 5% are allowed, and 3% were used.
@@ Service level objectives | Google SRE Book | https://sre.google/sre-book/service-level-objectives/
@@ Implementing SLOs | Google SRE Workbook | https://sre.google/workbook/implementing-slos/

## 158 Multi-region
~~ If there is only one ice cream shop in the country, most people have a long trip, and if it shuts nobody gets any. Shops in several towns fix both. But now you must keep every shop's recipe book the same.
Several regions give you resilience, shorter distances and compliance with data rules. They also double much of the effort.

Active-passive is simpler: a second region is ready and takes over in an emergency. Active-active uses both all the time and needs an answer for simultaneous writes. For AI there are more things to consider: models are not available in every region, GPU capacity must be reserved there in advance, limits often apply per region, and the vector index has to be replicated.

Network distance is seldom the main reason. 150 ms more matters little for an answer of six seconds, but it does for voice.
!! A second region nobody has ever switched to. Practise it on a normal working day.
>> Write the steps for failing over one AI feature. What would be missing in the second region today?
?? EU customer data must stay in the EU. The EU region goes down. What about failing over to the US?
- Do it automatically, availability comes first
+ Do not do it for this data; use a second EU region
- Do it, and tell customers later
== Data rules apply during an outage too, so redundancy must be inside the permitted area.
@@ Deployment Stamps pattern | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/patterns/deployment-stamp
@@ Static stability using Availability Zones | Amazon Builders' Library | https://aws.amazon.com/builders-library/static-stability-using-availability-zones/

## 159 Fallback providers
~~ If your usual shop is shut, you go to the other one. But its bread is a bit different, so you try it before the day you need it. Test your second AI provider early, because the same words may get a different answer.
[[102]] covers the principle. In operation, the question is whether the switch really works on the day.

For each model, name a tested replacement with another provider, with its own prompt version and eval result. Keep keys, contracts, data protection approval and sufficient limits ready: when a big provider fails, everyone moves to the others at the same time.

Send a small, constant share of traffic to the replacement, for example 1 to 5%. Then you know it works. Decide how you return: slowly and automatically after several good checks, so you do not jump back and forth.
!! The replacement runs on the same cloud or uses the same model behind the scenes. Then both fail together.
>> Fill in a table for your most important feature: main model, replacement, eval results of both, limit, last tested on.
?? What shows best that the fallback works?
- It is described in the documentation
+ It handles a small share of real traffic all the time
- The provider promises 99.9%
== What runs constantly is proven. What only exists on paper fails when needed.
@@ Fallbacks | LiteLLM docs | https://docs.litellm.ai/docs/proxy/reliability
@@ Prebuilt middleware: model fallback | LangChain docs | https://docs.langchain.com/oss/python/langchain/middleware/built-in

## 160 Cost dashboards
~~ A water meter shows how much you use. If the number jumps, there may be a leak, and you want to find it today, not when the bill comes. A cost dashboard is the meter for AI money, with a name next to each tap.
A good cost dashboard answers three questions: how much are we spending, on what, and is something unusual happening?

At the top, show spending today and the forecast for the month against the budget. Below, a breakdown by feature, model, tenant and prompt version. Then unit costs, which say more than totals: cost per solved ticket or per active user. Rising spending with constant unit cost is growth. Rising unit cost is a problem.

```sql
SELECT date_trunc('day', ts) AS day, feature,
       sum(cost_usd) AS usd,
       1000 * sum(cost_usd) / count(*) AS usd_per_1k
FROM llm_calls WHERE ts > now() - interval '30 days'
GROUP BY 1, 2 ORDER BY 1, 3 DESC;
```
Set alerts for sudden jumps by the hour, and compare monthly with the provider's invoice.
!! Alerting only on the monthly budget. A loop on Friday evening has used it up by Monday.
>> Create the table `llm_calls`, fill it with sample data and run the query above.
?? Spending doubles, and cost per solved ticket stays the same. What does it mean?
- An error in the prompt
+ Usage has grown
- The provider has raised its prices
== Each result costs the same as before, so there are simply more of them.
@@ Token and cost tracking | Langfuse docs | https://langfuse.com/docs/observability/features/token-and-cost-tracking
@@ Cost tracking | LangSmith docs | https://docs.langchain.com/langsmith/cost-tracking

# Capstone: Serve an open model and measure cost per 1,000 requests
Run an open model behind an OpenAI-compatible API, load it with realistic traffic, and calculate what 1,000 requests cost at different levels of concurrency.
- [ ] The benchmark works against any OpenAI-compatible server
- [ ] TTFT, total time (p50, p95) and tokens per second are measured from the stream
- [ ] It runs at concurrency 1, 4 and 16, and shows where latency starts to climb
- [ ] Cost per 1,000 requests is calculated from the hourly price and measured throughput
- [ ] Failed requests are counted and not hidden
- [ ] Next step: run it against vLLM on a rented GPU and compare with an API price
file: capstones/bench.py
