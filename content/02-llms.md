# Large Language Models
What happens between your prompt and the answer, and which of the knobs matter.

## 21 Tokenization
~~ An AI builds sentences from little word-bricks. "Cat" might be one brick, but "strawberry" could be two or three snapped together. It sees the bricks, not the letters, which is why it can stumble when you ask how many r's there are.
Models read numbers, so text is first split into tokens from a fixed vocabulary. Byte pair encoding starts from bytes and repeatedly merges the most frequent neighbouring pair, so common words become one token and rare ones several.

In English a token is about four characters or three quarters of a word. Hindi, Tamil, code and long numbers often need more tokens for the same meaning, which makes them slower and more expensive.

Tokenization explains odd failures. A model sees `strawberry` as a few chunks, so counting its letters is hard. Each model family has its own tokenizer, so count with the right one.

```python
import tiktoken
enc = tiktoken.get_encoding("o200k_base")
for s in ["hello world", "नमस्ते दुनिया", "x = foo[12345]"]:
    print(len(enc.encode(s)), s)
```
!! Estimating cost with "words x 1.3" for non-English text. Measure with a tokenizer on real samples.
>> Count tokens for one paragraph in English and the same paragraph in your own language. Compute the ratio.
?? Why do models struggle to count letters in a word?
- They cannot do arithmetic
+ They receive multi-character tokens, not individual letters
- The temperature is too high
== The spelling inside a token is never shown directly. The model must have learned it.
@@ LLM course: tokenizers | Hugging Face | https://huggingface.co/learn/llm-course/chapter6/1
@@ Neural machine translation of rare words with subword units | arXiv | https://arxiv.org/abs/1508.07909

## 22 Transformers
~~ Imagine a class passing round a sentence. Each child looks after one word, listens to the others and adds what they learned. After many rounds, the class guesses the next word. A transformer is that class, and it guesses one word at a time.
A transformer turns each token into a vector, then passes all vectors through a stack of identical blocks. Each block has attention, where tokens exchange information, and a feed-forward network, where each token is processed alone. Residual connections add each block's output to its input so deep stacks can train.

The last vector is projected onto the vocabulary to give a score for every possible next token. Chat models are decoder-only: each position can look only at earlier ones. Generation is this one step repeated, with each new token added to the input.

Attention alone does not know order, so position is injected, today mostly by rotary embeddings (RoPE).
!! Picturing the model as a lookup of stored documents. It has weights only. Facts are spread across them, which is why recall is imperfect.
>> Draw one block from memory: input, normalisation, attention, add, normalisation, feed-forward, add. Then check against a reference.
?? In which part of a block does information move between tokens?
- The feed-forward network
+ The attention layer
- The residual connection
== The feed-forward layer applies the same function to each position on its own.
@@ The Illustrated Transformer | Jay Alammar | https://jalammar.github.io/illustrated-transformer/
@@ Attention Is All You Need | arXiv | https://arxiv.org/abs/1706.03762

## 23 Self-attention
~~ In "the dog chased the ball because it was bouncy", what is "it"? You look back and work out it means the ball. Self-attention lets every word look at the others and decide which ones matter most to it.
For each token the model computes three vectors: a query (what am I looking for), a key (what do I offer) and a value (what I pass on). The query is compared with every key, the scores go through softmax to become weights that sum to one, and the output is the weighted sum of the values.

In "The trophy did not fit in the case because it was too big", the vector for "it" can draw mostly from "trophy". Multiple heads do this in parallel and learn different relations. A causal mask hides later tokens.

Every token compares with every other, so compute grows with the square of the length.

```python
def attention(Q, K, V, mask):
    s = Q @ K.transpose(-2, -1) / K.shape[-1] ** 0.5
    s = s.masked_fill(mask == 0, float("-inf"))
    return s.softmax(-1) @ V
```
!! Forgetting the division by the square root of the key size. Scores grow with dimension, softmax saturates, and gradients vanish.
>> Work one example by hand: three tokens, two-dimensional queries, keys and values. Compute the output for the last token.
?? What does the causal mask do?
- Removes padding only
+ Prevents a position from using tokens that come after it
- Speeds up softmax
== Without it, training would let the model copy the answer it is meant to predict.
@@ Attention? Attention! | Lilian Weng | https://lilianweng.github.io/posts/2018-06-24-attention/
@@ The Annotated Transformer | Harvard NLP | https://nlp.seas.harvard.edu/annotated-transformer/

## 24 Context window
~~ Your school desk only has room for so many papers. When it is full, something has to come off before you add another. The context window is the AI's desk. Anything that isn't on the desk, it can't see.
The context window is the maximum number of tokens the model can handle in one request, usually counting input and output together. System prompt, history, documents, tool definitions and the answer all share it.

The model keeps nothing between requests. A chat feels continuous because your app sends the history again every time, so each turn costs more than the last.

A large window does not mean equal attention everywhere. Models tend to use the start and end better than the middle, and irrelevant text can lower quality. Select what goes in ([[70]]).
!! Filling the window and leaving no room for the answer, which is then cut off. Check the finish reason for a length stop.
>> For a chat of 20 turns with 200 tokens each, add up the total input tokens billed across the entire conversation.
?? How does a chat model remember your name from ten messages ago?
- It updated its weights
+ Your app sent that message again as part of the prompt
- It keeps a session on the GPU
== The API is stateless. Even prompt caching only makes the repeated text cheaper. It still has to be sent.
@@ Context windows | Claude docs | https://platform.claude.com/docs/en/build-with-claude/context-windows
@@ Lost in the Middle: how language models use long contexts | arXiv | https://arxiv.org/abs/2307.03172

## 25 KV cache
~~ When you do a long sum, you write down the steps so you don't start again each time. The KV cache is the AI's rough paper. It keeps the work it already did on earlier words, so each new word is quicker.
To generate token 501, the model needs keys and values for the previous 500. They do not change, so they are stored. Generation then has two phases: prefill processes the full prompt in parallel and fills the cache, decode produces one token at a time using it.

The cache trades memory for compute, and the memory is large. It grows with layers, heads, sequence length and number of simultaneous requests. On a busy server the KV cache, more than the weights, decides how many users fit on a GPU.

```text
bytes = 2 (K and V) x layers x kv_heads x head_dim x tokens x bytes_per_value
32 layers, 8 heads, dim 128, 8192 tokens, fp16  ->  1 GiB per sequence
```
!! Sizing a GPU by model weights alone. It loads fine, then runs out of memory at the tenth concurrent user.
>> Use the formula with 32,000 tokens and 20 users. How much memory is that?
?? What does the KV cache avoid?
- Loading the weights
+ Recomputing keys and values for tokens already processed
- Sampling the next token
== Without it, each new token would reprocess the complete sequence.
@@ KV cache strategies | Hugging Face | https://huggingface.co/docs/transformers/kv_cache
@@ KV caching explained | Hugging Face | https://huggingface.co/blog/not-lain/kv-caching

## 26 Temperature, top-p
~~ Picture a bag of sweets with one big favourite and some odd flavours. Low temperature means you nearly always take the favourite. High temperature means you sometimes grab a weird one. Top-p throws the oddest sweets out of the bag first.
The model outputs a probability for each possible next token, and sampling picks one. Temperature reshapes the distribution: low values sharpen it towards the top choice, high values flatten it. Top-p keeps the smallest set of tokens whose probabilities add up to p, and samples from those. Top-k keeps a fixed number.

For extraction, classification and code, use a low temperature. For brainstorming, go higher. Change temperature or top-p, usually not both. Some reasoning models fix or ignore these settings, so check the docs of your model.

```python
def sample(logits, temperature):
    z = [l / temperature for l in logits]
    m = max(z); e = [math.exp(x - m) for x in z]
    return random.choices(range(len(e)), weights=e)[0]
```
!! Expecting temperature 0 to give identical output each time. Batching and floating-point effects still cause differences.
>> Send the same prompt five times at temperature 0 and five times at 1. Count the distinct answers.
?? An invoice extractor sometimes invents field values. Does lowering temperature solve it?
- Yes, temperature controls truthfulness
+ It reduces variation, but a confidently wrong answer stays wrong
- No, you should raise it
== Temperature controls randomness. Correctness needs better input, validation and evals.
@@ How to generate text | Hugging Face | https://huggingface.co/blog/how-to-generate
@@ The curious case of neural text degeneration | arXiv | https://arxiv.org/abs/1904.09751

## 27 System prompts
~~ Before a school play, the teacher tells an actor: "You are a kind doctor. Speak softly. Don't leave the stage." The audience never hears it, but it shapes everything the actor does. A system prompt is that note for the AI.
The system prompt sets role, rules, tone and output format for the whole conversation. Models are trained to give it more weight than user messages, though that is a tendency and not a guarantee.

Good ones are specific. State who the user is, what the task is, what to do in unclear cases, and what the output must look like. Give the reason for a rule, since the model can then apply it to cases you did not list. Separate sections with headings or tags.

```text
You answer billing questions for Acme customers.
Use only the text in <docs>. If the answer is not there, say so and
offer to open a ticket, because wrong billing advice costs people money.
Reply in the customer's language, in under 120 words.
```
!! Placing secrets or access rules in the system prompt. Users can often extract it. Enforce permissions in code.
>> Take a vague prompt such as "You are a helpful assistant" and rewrite it for one real job. Test both on five inputs.
?? Where should "only managers may see salaries" be enforced?
- In the system prompt, in capitals
+ In the code that fetches data, before the model sees it
- In a few-shot example
== Prompt rules can be talked around. Data that was never in the context cannot leak.
@@ Prompt engineering overview | Claude docs | https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview
@@ The Instruction Hierarchy | arXiv | https://arxiv.org/abs/2404.13208

## 28 Few-shot
~~ It is hard to explain a new card trick with words alone, so you show it two or three times. Then your friend gets it. Few-shot prompting is the same: show the AI a few examples of what you want, and it copies the pattern.
Few-shot prompting shows examples of input and output before the real input. The model picks up format, tone and edge-case handling from the pattern, with no training.

Three to five varied examples usually beat a long description. Include the hard cases and at least one "none of these" case. Keep the format identical across examples, because the model copies everything, including mistakes.

```text
Review: "Arrived late but works great" -> mixed
Review: "Broke on day two" -> negative
Review: "What is the warranty?" -> not_a_review
Review: "{input}" ->
```
!! Examples that all have the same label or length. The model learns the skew and repeats it.
>> Classify 20 messages with zero examples, then with four. Compare accuracy.
?? Which example is the most useful to add?
- Another easy, typical case
+ A confusing case that the model gets wrong today
- The longest input you have
== Examples teach most where behaviour is undefined or wrong. Easy cases already work.
@@ Few-shot prompting | Prompt Engineering Guide | https://www.promptingguide.ai/techniques/fewshot
@@ Language models are few-shot learners | arXiv | https://arxiv.org/abs/2005.14165

## 29 Structured outputs
~~ If you ask a friend about their holiday, you get a long story. If you give them a form with boxes for "where", "when" and "how long", you get neat answers. Structured output hands the AI the form, so your program can read what comes back.
Code needs data and not prose. Structured output makes the model return JSON that follows your schema. The strong form constrains decoding: at each step, tokens that would break the schema are blocked, so the result always parses. Plain "reply in JSON" instructions are weaker and need validation plus a retry.

Define the schema once with Pydantic or Zod, derive the JSON Schema, and validate what comes back. Use enums for closed sets, and allow `null` where the source may lack the value, otherwise the model has to invent one.

```python
class Invoice(BaseModel):
    vendor: str
    total: Decimal
    currency: Literal["INR", "USD", "EUR"]
    due_date: date | None   # may be absent
```
!! Treating valid JSON as correct data. The schema guarantees the shape. The numbers can still be wrong.
>> Write a schema for a job posting, extract five of them, and check each field by hand.
?? A required `phone` field gets made-up numbers when the document has none. Best fix?
- Lower the temperature
+ Make the field nullable and say to use null when absent
- Ask for XML
== A required field forces some value. Give the model an honest way out.
@@ Structured outputs | Claude docs | https://platform.claude.com/docs/en/build-with-claude/structured-outputs
@@ Models | Pydantic docs | https://docs.pydantic.dev/latest/concepts/models/

## 30 Function calling
~~ The AI is like a clever friend sitting in a chair who can't get up. It can say "please look out of the window and tell me if it's raining." You do the looking and report back. Function calling is the AI asking, and your code doing.
You describe functions with a name, a description and a parameter schema. The model can answer with text or with a structured request to call one. It never executes anything: your code validates the arguments, runs the function, and sends the result back so the model can continue.

The description is what the model chooses by. Say what the tool does, when to use it and when not to. Fewer distinct tools work better than many overlapping ones.

```json
{"name": "get_weather",
 "description": "Current weather for a city. Not for forecasts.",
 "parameters": {"type": "object",
   "properties": {"city": {"type": "string"}},
   "required": ["city"]}}
```
!! Trusting arguments because they match the schema. `{"user_id": 7}` may be valid and belong to somebody else. Check permission in the tool.
>> Define two tools with similar jobs. Write descriptions until the model picks correctly for ten different questions.
?? Who runs the function?
- The model provider's servers, always
+ Your application, after checking the arguments
- The model itself, inside its weights
== The model produces a request. For tools you define, execution and safety are yours. Some providers also offer hosted tools that they run.
@@ Tool use overview | Claude docs | https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
@@ Function calling | Prompt Engineering Guide | https://www.promptingguide.ai/applications/function_calling

## 31 Reasoning models
~~ Some questions you answer straight away, like 2 + 2. For a hard puzzle you use scrap paper first. Reasoning models are AIs that use scrap paper before they answer. They do better on puzzles, but they are slower and use up more paper.
Reasoning models are trained, largely with reinforcement learning, to work through a problem in intermediate tokens before answering. They try steps, check them and backtrack. This helps with maths, code, planning and multi-step questions.

You pay for those tokens in money and time, even when they are hidden or summarised. Many APIs let you set an effort level or a budget. For simple extraction or classification, a small fast model is often as good.

Prompt them with the goal and the constraints. Detailed step-by-step instructions can get in the way of a model that already plans.
!! Treating the visible reasoning as a faithful record of how the answer was reached. It can differ from what drove the output.
>> Run ten easy and ten hard tasks with low and high effort. Note accuracy, latency and tokens for each.
?? Which task gains the least from a reasoning model?
- Finding a race condition in code
+ Labelling a message as spam or not spam at high volume
- Planning a data migration
== Short pattern-matching tasks see little benefit, and volume multiplies the extra cost.
@@ Understanding reasoning LLMs | Sebastian Raschka | https://magazine.sebastianraschka.com/p/understanding-reasoning-llms
@@ DeepSeek-R1 | arXiv | https://arxiv.org/abs/2501.12948

## 32 Prompt caching
~~ If a teacher reads the same long story before every question, the class wastes the whole day. Better to read it once, remember it, and then just answer questions. Prompt caching lets the AI remember the long part that never changes.
If many requests start with the same text, the provider can keep the processed state of that prefix (its KV cache) and skip the work next time. Cached input is billed at a large discount and the first token arrives sooner.

It matches from the first token onwards and stops at the first difference. So order your prompt from stable to changing: tool definitions, system prompt, documents, history, then the new message. Some providers cache automatically, others need a marker. Entries expire, often within minutes.

```text
[tools][system][handbook 20k tokens]  <- same every time: cached
[history][new question]               <- changes: full price
```
!! Putting the current time or a user name at the top of the system prompt. Every request becomes different at token one and nothing is cached.
>> Look at the prompt of one app. Mark the first part that differs between two requests, and move it as late as possible.
?? A timestamp sits on line one of a 20,000-token prompt. What does the cache save?
- All except the first line
+ Nothing, since the prefix differs from the start
- Half
== Each position's state depends on everything before it, so a difference invalidates all that follows.
@@ Prompt caching | Claude docs | https://platform.claude.com/docs/en/build-with-claude/prompt-caching
@@ Prompt Cache: modular attention reuse | arXiv | https://arxiv.org/abs/2311.04934

## 33 Token pricing
~~ Imagine a shop that charges for every word you say and even more for every word they say back. You would soon learn to be short and clear. AI companies charge that way, by tokens, and long answers usually cost the most.
APIs charge per million tokens, with separate rates for input, cached input and output. Output usually costs several times more than input. Reasoning tokens are normally billed as output.

Estimate with a formula, then compare with the usage figures that each response returns. Prices change often, so keep them in a config file with a date.

```python
def cost(in_tok, cached, out_tok, p):   # p = price per million
    return ((in_tok - cached) * p["in"] + cached * p["cached"]
            + out_tok * p["out"]) / 1e6
```
Work in cost per completed task. A cheap model that needs three attempts may cost more than a better one that succeeds the first time.
!! Forgetting that chat history is sent again each turn. Cost grows roughly with the square of conversation length unless you trim or cache.
>> Look up today's prices for two models. Compute the monthly bill for 10,000 requests a day at 2,000 input and 300 output tokens.
?? Which change usually cuts the bill of a long-prompt, short-answer app the most?
- Shortening the answers
+ Caching or trimming the input
- Lowering temperature
== When nearly all tokens are input, that is where the money is. Measure your ratio before optimising.
@@ Pricing | Claude docs | https://platform.claude.com/docs/en/about-claude/pricing
@@ Token counting | Claude docs | https://platform.claude.com/docs/en/build-with-claude/token-counting

## 34 Hallucinations
~~ Some children would rather make up an answer than say "I don't know." AI can do that too. It is built to say what sounds right, not to check what is right. So give it the facts to read, and let it say "I'm not sure."
A model produces likely text, and likely is not the same as true. Hallucination is a fluent statement without support. It is most common for rare facts, exact numbers, citations, and questions that contain a false assumption. Training and benchmarks also tend to reward a guess over "I don't know".

You reduce it in layers. Give the source text ([[41]] onwards). Allow and encourage "not found". Ask for quotes or citations, and check them in code. Use tools for calculations and live data. Measure faithfulness ([[86]]).

You will not reach zero, so design for it: show sources, and keep a person in the loop where errors are costly.
!! Asking the model "are you sure?" as a check. It may change a right answer or defend a wrong one.
>> Ask a model about a paper that does not exist. Then add "say so if you cannot verify it" and compare.
?? Which gives the strongest protection against invented refund rules?
- "Do not hallucinate" in the prompt
+ Supplying the policy text and verifying that the answer quotes it
- Temperature 0
== Grounding gives a source, and verification catches the cases where the model ignores it.
@@ Reduce hallucinations | Claude docs | https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations
@@ Why language models hallucinate | arXiv | https://arxiv.org/abs/2509.04664

## 35 Multimodal input
~~ You can learn about a cat from a story, a photo or a meow. Older AIs could only read the story. Multimodal ones can look at the photo too. They chop the picture into small squares and read the squares a bit like words.
Many models accept images, and some take audio or video. An image is cut into patches, each patch becomes a vector, and these join the sequence next to text tokens. So images use context and cost money, and higher resolution means more tokens.

They do well with screenshots, charts, receipts and handwriting. They are weaker at exact counting, precise positions, small text and reading values off a dense chart. Crop to the region that matters.

For documents, sending the page image alongside its extracted text often works better than either one.
!! Sending a huge photo and expecting tiny text to be readable. Providers downscale large images. Crop or tile first.
>> Photograph a receipt. Ask for structured JSON, then check every number.
?? A model misreads small print in a full-page scan. What do you try first?
- A longer prompt
+ Crop and enlarge the relevant area
- A higher temperature
== If the detail was lost in downscaling, no prompt can bring it back.
@@ Vision | Claude docs | https://platform.claude.com/docs/en/build-with-claude/vision
@@ An image is worth 16x16 words | arXiv | https://arxiv.org/abs/2010.11929

## 36 Streaming
~~ When someone tells you a story, you hear it as they speak. You don't wait for the whole thing in silence. Streaming shows the AI's words as they are made, so it feels quicker even though the story takes just as long.
Streaming sends tokens as they are produced. Total time is the same, but the user sees text within a second and not after fifteen. APIs usually send Server-Sent Events ([[15]]) with small deltas that you join.

Handle the edges. The connection can drop halfway. Tool-call arguments arrive as fragments of JSON, so parse them once complete. Token usage often comes in the last event. If the user leaves, cancel upstream so you stop paying.

```python
text = ""
for event in stream:
    if event.type == "delta":
        text += event.text
        print(event.text, end="", flush=True)
    elif event.type == "done":
        usage = event.usage
```
!! Moderating the finished answer only. With streaming the user has read it already. Check in chunks or hold a short buffer.
>> Print a streamed reply to your terminal and measure time to first token and total time.
?? What does streaming improve?
- Total generation time
+ How soon the user sees something
- Token cost
== The model works at the same speed. Perceived latency is what changes.
@@ Streaming messages | Claude docs | https://platform.claude.com/docs/en/build-with-claude/streaming
@@ Custom responses: StreamingResponse | FastAPI docs | https://fastapi.tiangolo.com/advanced/custom-response/

## 37 Fine-tune vs prompt
~~ If you want a chef to make your sandwich a special way, you can just tell them. That is prompting. Sending the chef to sandwich school for a month is fine-tuning. Try telling them first, because it is quicker and easy to change.
Start with the prompt. Add examples, then retrieval, then consider fine-tuning. Each step costs more effort and is slower to change.

Fine-tuning adjusts weights with your examples. It is good for consistent style, strict formats, narrow classification, and making a small model match a big one on a single task. It is a poor way to add facts: they are learned unreliably, go stale, and cannot be cited. Use RAG for knowledge.

Before you tune, you need an eval set, a prompt baseline and usually hundreds of clean examples. Without the first two, you cannot tell whether it helped.
!! Fine-tuning to fix a problem that one clear sentence in the prompt would fix.
>> List three problems in an AI product you use. For each, decide on prompt, RAG or fine-tune and give the reason.
?? The assistant must know prices that change weekly. Which approach?
- Fine-tune every week
+ Look them up and put them in the context
- Raise the context window
== Changing facts belong in a data source that you can update, audit and cite.
@@ Does fine-tuning LLMs on new knowledge encourage hallucinations? | arXiv | https://arxiv.org/abs/2405.05904
@@ Is fine-tuning still valuable? | Hamel Husain | https://hamel.dev/blog/posts/fine_tuning_valuable.html

## 38 LoRA
~~ To change a big painting you could repaint all of it, or lay a clear sheet on top and draw just the changes. LoRA is the clear sheet. The big AI stays as it was, and you train a small extra layer you can swap in and out.
Full fine-tuning updates every weight, which needs a lot of GPU memory. LoRA freezes the model and learns a small correction to selected layers, written as the product of two thin matrices. For a 4096 x 4096 layer at rank 16, that is about 131,000 trained numbers in place of 16.8 million.

The adapter is a small file, often tens of megabytes. You can keep one base model and swap adapters per customer or task. QLoRA also holds the frozen base in 4-bit, so a consumer GPU can tune mid-sized models.

```python
# W stays frozen; A is (r x in), B is (out x r) and starts at zero
y = x @ W.T + (alpha / r) * (x @ A.T) @ B.T
```
!! Raising the rank to fix weak results. Bad or few examples are the more common cause. Look at the data first.
>> Compute the number of trained parameters for rank 8 and rank 64 on a 4096 x 4096 layer.
?? Why does B start at zero?
- To save memory
+ So training begins exactly at the original model's behaviour
- To keep the base frozen
== With B at zero, the correction is zero. The adapter then learns only the difference that is needed.
@@ LoRA: low-rank adaptation of large language models | arXiv | https://arxiv.org/abs/2106.09685
@@ LoRA | Hugging Face PEFT docs | https://huggingface.co/docs/peft/main/en/conceptual_guides/lora

## 39 Quantization
~~ You could say you are 142.37 centimetres tall, or just "about 142". The second is shorter and nearly as useful. Quantization rounds the numbers inside an AI so it takes less space, and it stays almost as clever.
Weights are commonly stored in 16 bits each. Quantization stores them in 8 or 4 bits with a scale factor to convert back. A model with 7 billion parameters takes about 14 GB at 16-bit, 7 GB at 8-bit and 3.5 GB at 4-bit, plus overhead.

Smaller weights also mean less data to move, and memory bandwidth is what usually limits decoding, so generation can be faster. Quality loss at 8-bit is typically small. At 4-bit it depends on the model and method, and tends to show in reasoning, code and less common languages.

Test on your own task. Average benchmark scores hide the losses that matter to you.
!! Forgetting that the KV cache is separate. Quantising weights does not shrink it.
>> Compute the weight size of a 70-billion-parameter model at 16, 8 and 4 bits. Which fits on a 48 GB card?
?? Roughly how much memory do the weights of a 13B model need at 4-bit?
- 13 GB
+ 6.5 GB
- 26 GB
== 13 billion x 0.5 bytes = 6.5 GB, before the KV cache and runtime overhead.
@@ A gentle introduction to 8-bit matrix multiplication | Hugging Face | https://huggingface.co/blog/hf-bitsandbytes-integration
@@ Quantization concepts | Hugging Face | https://huggingface.co/docs/transformers/quantization/concept_guide

## 40 Distillation
~~ A wise teacher spent years learning. A pupil can learn a lot faster by copying how the teacher answers. Distillation is a big AI teaching a small one. The small one is quicker and cheaper, though it won't know everything the teacher does.
Distillation trains a small student model to copy a large teacher. In the classic form the student matches the teacher's full probabilities, which say more than the single right answer: that "sofa" was nearly "couch" and nowhere near "banana". With LLMs, people often generate teacher answers and fine-tune the student on them.

It works best for a narrow task. The student will not match the teacher everywhere, and it inherits the teacher's errors. Filter the generated data and test against human labels.

Check the licence. Many providers restrict using their outputs to train competing models.
!! Evaluating the student only on agreement with the teacher. If both are wrong, the score still looks perfect.
>> Write the plan for distilling one task: which inputs, how many teacher answers, how you filter them, which test set.
?? What extra information do soft labels carry?
- The teacher's weights
+ How likely the alternatives were, beyond the top answer
- The training data of the teacher
== Relative probabilities reveal similarity between options, so each example teaches more.
@@ Distilling the knowledge in a neural network | arXiv | https://arxiv.org/abs/1503.02531
@@ DistilBERT | arXiv | https://arxiv.org/abs/1910.01108

# Capstone: Streaming CLI chatbot with a token counter
Build a terminal chatbot that streams replies, keeps history within a budget, and shows tokens, cost and latency after each turn.
- [ ] Tokens appear as they arrive, with time to first token measured
- [ ] History is sent each turn, and the oldest turns are dropped to fit the budget
- [ ] The system prompt is never dropped
- [ ] Each turn prints input tokens, output tokens and running cost
- [ ] Ctrl+C cancels a reply without ending the session
- [ ] Next step: replace the estimate with your model's own tokenizer or usage figures
file: capstones/chatbot.py
