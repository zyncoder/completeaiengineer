# Evaluations
How you know that a change made things better, and find out before your users do.

## 81 Golden datasets
~~ A teacher keeps a set of questions with the right answers at the back. Every class takes the same test, so you can tell if they are getting better. A golden dataset is that test for your AI, made from questions real people ask.
A golden dataset is a fixed set of inputs with expected results or criteria. You run each new version against it. Without one, every change is judged by whichever two examples you happened to try.

Start with 30 to 50 cases. Take them from real use where you can: common requests, past failures, edge cases, and questions that should be refused or answered with "not found". Have someone who knows the subject write or check the answers.

Tag cases by type so you can see where a change helped and where it hurt. Keep part of the set aside, and do not tune against it.

```json
{"id": "refund-07", "tags": ["refund","student"],
 "question": "Can I return a student plan after 3 weeks?",
 "must_include": ["14 days"], "source": "student-plans.md"}
```
!! Generating the entire set with a model. The questions sound alike and miss how people really write. Use it to add variety to real cases.
>> Write 10 cases for one feature: 5 typical, 3 difficult, 2 that must be refused.
?? Your set has 200 cases and all pass. What does this suggest?
- The product is finished
+ The set is probably too easy, so add real failures
- You need a larger model
== A set that cannot fail cannot guide you. Every production bug should become a case.
@@ Your AI product needs evals | Hamel Husain | https://hamel.dev/blog/posts/evals/
@@ Datasets | Langfuse docs | https://langfuse.com/docs/evaluation/experiments/datasets

## 82 Error analysis
~~ If you keep losing at chess, "play better" doesn't help. But if you look back and see you lost your queen early in most games, you know what to practise. Error analysis means reading the mistakes, sorting them into piles and fixing the biggest pile.
Before choosing metrics, read outputs. Take 50 to 100 real traces, write a short note on what went wrong in each, then group the notes into categories and count them.

You might find that 40% of failures are wrong date handling and 5% are tone. Now you know what to fix, and which automatic checks to build. Look for the first error in a trace, since later ones often follow from it.

This is the least glamorous and most valuable part of evals. Repeat it after each larger change.
!! Starting with ready-made metrics such as "helpfulness: 4.2". The number does not say what to fix, and may not match what users complain about.
>> Read 20 outputs of any AI feature. Note the first problem in each and group them into at most six categories.
?? What should decide which automated evals you build?
- The list in your eval tool
+ The failure types you counted in real traces
- What other companies measure
== Measure the failures you have. Generic metrics often stay flat while your real problem grows.
@@ A field guide to rapidly improving AI products | Hamel Husain | https://hamel.dev/blog/posts/field-guide/
@@ LLM evals: frequently asked questions | Hamel Husain | https://hamel.dev/blog/posts/evals-faq/

## 83 LLM as a judge
~~ A teacher can't mark a thousand essays alone, so a helper marks them using the teacher's rules. First you check that the helper gives the same marks the teacher would. Here the helper is another AI.
Some qualities cannot be checked with code: is the tone right, does the summary cover the key points? A model can judge them at scale.

Make the task narrow. One judge per question, a yes or no answer, clear definitions with an example of pass and fail, and reasoning before the verdict. Then test the judge itself: label 50 to 100 cases by hand and compare. Look separately at how often it catches real failures and how often it raises false alarms.

Known biases: judges favour longer answers, the first option shown, and text similar to their own.

```text
Does the answer promise something the policy does not state?
Policy: {policy}
Answer: {answer}
Explain briefly, then finish with PASS or FAIL.
```
!! Using a judge nobody validated. If 95% of cases pass, a judge that always says PASS is 95% accurate and useless.
>> Label 20 outputs yourself. Run a judge on them and look at every disagreement.
?? How do you know a judge can be trusted?
- It uses the largest model
+ Its verdicts agree with human labels, for both passes and failures
- It gives scores with decimals
== A judge is a classifier, so evaluate it as one.
@@ Creating an LLM-as-a-judge that drives business results | Hamel Husain | https://hamel.dev/blog/posts/llm-judge/
@@ Judging LLM-as-a-judge with MT-Bench and Chatbot Arena | arXiv | https://arxiv.org/abs/2306.05685

## 84 Pairwise compare
~~ Scoring one biscuit out of ten is hard. Tasting two and picking the nicer one is easy. Pairwise comparison asks "A or B?" Swap which one comes first sometimes, because people and AIs often favour the first bite.
Scoring an answer from 1 to 10 is hard, and people and models drift. Choosing the better of two is easier and more consistent. Pairwise comparison shows two answers to the same input and asks which one wins, or whether it is a tie.

Remove position bias by judging each pair twice with the order swapped, and count it only if both agree. With many versions, an Elo or Bradley-Terry rating turns wins into a ranking.

It tells you which is better. It does not tell you whether either is good enough. Keep absolute checks for that.
!! Celebrating a 54% win rate on 50 pairs. That is well within chance. Work out the uncertainty before you decide.
>> Compare two prompts on 20 inputs, with order swapped. How often does the verdict change with the order?
?? A judge picks answer A when shown first and also picks B when shown first. What do you record?
- A win for A
+ A tie, because position decided
- A win for B
== The verdict followed the order and not the content.
@@ Chatbot Arena: an open platform for evaluating LLMs by human preference | arXiv | https://arxiv.org/abs/2403.04132
@@ Elo rating system | Wikipedia | https://en.wikipedia.org/wiki/Elo_rating_system

## 85 Rubric scoring
~~ "Is this a good cake?" starts an argument. "Is it cooked? Is it sweet? Does it have candles?" is easy to answer. A rubric turns one fuzzy question into small clear ones, so two judges give the same marks.
A rubric breaks "good" into separate criteria, each with a clear description. For a support reply: solves the question, states no unsupported fact, follows the refund policy, polite. Each is a yes or no, or a short scale where every level is described.

Several binary checks are more reliable than one score from 1 to 10, and show what failed. Weigh them if needed, and mark some as critical: an unsupported medical claim fails the reply, however polite it is.

Write rubrics with subject experts, and expect to refine them. Seeing real outputs shows people what they actually care about.
!! Scales without descriptions. One person's 3 is another's 4, and the average means nothing.
>> Write a rubric of five yes/no items for a meeting summary. Have two people apply it to the same five summaries.
?? Which criterion is the most usable?
- "The answer is high quality (1 to 10)"
+ "The answer names the refund deadline (yes/no)"
- "The answer feels right"
== Two graders would agree on it, and a failure tells you what to fix.
@@ Define success criteria and build evaluations | Claude docs | https://platform.claude.com/docs/en/test-and-evaluate/develop-tests
@@ G-Eval: NLG evaluation using GPT-4 | arXiv | https://arxiv.org/abs/2303.16634

## 86 Faithfulness
~~ You read a story about a red boat, then tell your friend about it. If you say the boat was blue, you were not faithful to the story. Faithfulness checks that everything the AI says is really in the pages it was given.
Faithfulness asks whether everything in the answer is supported by the supplied context. It is the main hallucination metric for RAG.

To measure it, split the answer into single claims and check each one against the context. Faithfulness is supported claims divided by all claims.

```text
Context: Refunds within 30 days. Student plans: 14 days.
Answer:  Student plans can be refunded within 14 days, by email.
Claims:  14 days -> supported    by email -> not supported
Faithfulness = 1/2
```
It is different from correctness. An answer can be faithful to an outdated document and still be wrong, or be true from general knowledge and still be unfaithful.
!! Reporting only the average. One invented claim in a medical answer matters more than the mean. Look at the failures.
>> Take three RAG answers, split them into claims and compute faithfulness by hand.
?? An answer is true, but is not in the retrieved text. How is it scored?
- Faithful, because it is true
+ Unfaithful, because the context does not support it
- It cannot be scored
== The metric tests grounding. Unsupported truths are luck you should not depend on.
@@ Faithfulness | Ragas docs | https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/faithfulness/
@@ Ragas: automated evaluation of retrieval augmented generation | arXiv | https://arxiv.org/abs/2309.15217

## 87 Answer relevance
~~ You ask "what time is lunch?" and someone says "lunch is a lovely meal." True, but it didn't answer you. Answer relevance checks whether the reply is about the thing you asked.
Answer relevance asks whether the reply addresses the question. An answer can be fully faithful and still useless: asked "how do I cancel?", it explains the history of the plans.

RAGAS estimates it by having a model generate questions that the answer would fit, then measuring how similar these are to the real one. A direct judge with a yes or no question is simpler: "does this answer let the user do what they asked?"

Read it along with faithfulness. High relevance and low faithfulness suggests invention. The reverse suggests poor retrieval or a prompt that rambles.
!! Counting a proper "I don't have that information" as irrelevant. Score cases that should be declined separately.
>> Write one answer that is faithful and irrelevant, and one that is relevant and unfaithful, to the same question.
?? Faithfulness is 0.98 and relevance 0.45. What is happening?
- The model invents facts
+ Answers stick to the sources but miss the question
- The judge is broken
== The text is grounded, but often in the wrong passages or with the wrong focus.
@@ Response relevancy | Ragas docs | https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/answer_relevance/
@@ ARES: automated evaluation framework for RAG | arXiv | https://arxiv.org/abs/2311.09476

## 88 Context precision
~~ You ask a friend to bring your blue crayons. They bring ten crayons, but only two are blue and those are at the bottom. Context precision checks that what was fetched is useful, and that the useful bits are on top.
Context precision looks at retrieval: of the chunks you fetched, how many were relevant, and were they near the top? Low precision means the model has to dig through noise, and you pay for it.

Plain precision at k is relevant chunks among the first k, divided by k. The RAGAS version averages precision at each relevant position, so it rewards putting good chunks first.

```text
relevant? [yes, no, yes, no]   precision@4 = 2/4 = 0.50
average precision = (1/1 + 2/3) / 2 = 0.83
```
Raise it with reranking, better chunks, metadata filters or a smaller k.
!! Improving precision by sharply reducing k. Precision rises, and the chunk you needed may be gone. Watch recall as well.
>> Compute both numbers for the pattern [no, yes, yes, no].
?? Which change most directly raises precision?
- Fetching more chunks
+ Reranking and keeping only the best few
- Raising the output limit
== Fetching more usually helps recall and lowers precision.
@@ Context precision | Ragas docs | https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/context_precision/
@@ Evaluation measures in information retrieval | Wikipedia | https://en.wikipedia.org/wiki/Evaluation_measures_(information_retrieval)

## 89 Context recall
~~ You need eggs, flour and milk for pancakes. Your helper brings only eggs. What they brought is right, but you still can't make pancakes. Context recall asks whether everything you needed was fetched.
Context recall asks whether retrieval found everything the answer needs. If the needed passage is missing, the model cannot answer correctly, whatever the prompt.

Calculate it from labelled relevant chunks (found divided by all relevant) or by splitting the reference answer into claims and counting how many the retrieved context supports. It needs a reference, so it is an offline metric.

Check this first when a RAG answer is wrong. If recall failed, work on search. If the right passage was there and the answer is still wrong, work on the prompt or the model.
!! Tuning the prompt for a week when the right chunk was never retrieved. Split retrieval errors from generation errors first.
>> Take ten wrong answers. For each, check whether the right passage was in the context. Count both groups.
?? The right chunk is always retrieved, but answers are wrong. Where is the problem?
- In the embeddings
+ In generation: the prompt, the model or too much noise
- In the chunk size only
== Recall is fine, so retrieval did its job. Look at what happens with the context.
@@ Context recall | Ragas docs | https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/context_recall/
@@ Precision and recall | Wikipedia | https://en.wikipedia.org/wiki/Precision_and_recall

## 90 Tool-call accuracy
~~ You ask someone to put two sugars in the tea. Did they pick the sugar or the salt? And was it two spoons? Tool-call accuracy checks both: the right tool, with the right details.
For agents, check the actions as well as the final text. Did it choose the right tool? Were the arguments correct? Did it avoid calling one when none was needed?

Most of this can be tested with code. Give an input, record the call, compare name and arguments with the expected ones. Compare meaning and not text: `2026-03-05` equals `March 5`, and a free-text search query needs a looser check.

```python
case = {"input": "Weather in Pune?", "tool": "get_weather", "args": {"city": "Pune"}}
call = agent.first_call(case["input"])
assert call.name == case["tool"]
assert call.args["city"].lower() == case["args"]["city"].lower()
```
Include cases where the right action is a question back to the user.
!! Testing only that a tool was called. The right tool with the wrong customer id is worse than no call.
>> Write eight cases for a two-tool agent, including two where no tool should be called.
?? "Book a table" has no date. What is the correct behaviour?
- Call `book` with today's date
+ Ask for the date without calling the tool
- Call `book` with an empty date
== Guessing required arguments leads to wrong actions. Not calling is something to test.
@@ Agents: tool call metrics | Ragas docs | https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/agents/
@@ Gorilla: large language model connected with massive APIs | arXiv | https://arxiv.org/abs/2305.15334

## 91 Trajectory evals
~~ Your friend arrives at the party, but they went the wrong way three times and climbed a fence. They got there, but the route was silly. Trajectory evals look at the whole route an agent took as well as where it ended up.
A trajectory is the full path of an agent: every step, call and result. Two runs may give the same answer, one in 3 steps and one in 25 with two dangerous calls along the way.

Check outcome first: is the final state right, does the booking exist in the calendar? Then the path: necessary steps present, forbidden ones absent, order respected where it matters, steps and cost within limits. Avoid demanding one exact sequence, since several paths can be valid.

Agents vary between runs. Run each case several times and report the success rate.
!! Accepting "I have booked the meeting" as proof. Check the calendar.
>> For the meeting agent, write three outcome checks and three path checks.
?? An agent reaches the right result in an unexpected order. How do you score it?
- Fail, it differs from the reference path
+ Pass, if the outcome is right and no rule was broken
- Run it again until it matches
== Exact path matching punishes good solutions. Specify only the constraints that matter.
@@ Demystifying evals for AI agents | Anthropic | https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
@@ Trajectory evaluations | LangChain docs | https://docs.langchain.com/langsmith/trajectory-evals

## 92 Regression suites
~~ You fix the squeaky wheel on your bike and the brakes stop working. So after every fix you check the whole bike. A regression suite is the list of things that used to work, checked again after every change.
A regression suite makes sure that what worked still works. A prompt change that fixes one case easily breaks five others, and you will not see it by hand.

Keep two groups. Regression cases should pass nearly every time, and a failure blocks the release. Capability cases are hard ones you are working towards, where a low score is normal. When a capability case passes reliably, move it to the first group.

Always compare with the previous version on the same cases, and look at which cases changed. The same average can hide ten fixes and ten new failures.
!! Deleting cases that fail "because they are flaky". Find out if the check is poor or the product is unstable.
>> Change one word in a prompt, run 20 cases on both versions and list every case that changed.
?? Both versions score 85%. Are they equal?
- Yes
+ Not necessarily, since different cases may have failed
- Yes, if temperature is 0
== Look at the differences case by case. One new failure may be critical.
@@ Getting started | promptfoo docs | https://www.promptfoo.dev/docs/getting-started/
@@ Regression testing | Wikipedia | https://en.wikipedia.org/wiki/Regression_testing

## 93 Evals in CI
~~ At the airport, every bag goes through the scanner before the plane, not after. Evals in CI put every change through the scanner. If the scores drop too far, the change doesn't get on the plane.
Run evals automatically when a prompt, model, tool or retrieval setting changes, just like tests. Prompts are code: they belong in version control and in review.

Layer them by cost. On each pull request: fast deterministic checks and a small core set. Every night or before release: the full set with model judges. Set the threshold with some tolerance, because results vary, and block on critical cases without tolerance.

```yaml
- run: python run_evals.py --suite core --min-pass 0.9 --critical 1.0
  env: { LLM_API_KEY: "${{ secrets.LLM_API_KEY }}" }
```
Cache results for unchanged inputs and set a spending limit for the job.
!! A gate that fails at random. People learn to press "run again" and then ignore it. Repeat cases, or require a real drop.
>> Add an eval step to a repo. Break the prompt on purpose and confirm that the build goes red.
?? Which belongs in the check for each pull request?
- 5,000 cases with three judges
+ 50 core cases with mostly code-based checks
- Only a manual test
== It must be fast and stable enough that people respect it. The large run can go overnight.
@@ CI/CD integration | promptfoo docs | https://www.promptfoo.dev/docs/integrations/ci-cd/
@@ Workflow syntax for GitHub Actions | GitHub Docs | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax

## 94 Online evals
~~ Practising penalties in the garden is useful, but a real match is different: there is wind, noise and a goalkeeper. Online evals check how the AI does in the real match, with real people's questions.
Offline evals test known cases before release. Online evals look at real traffic after it. Users will ask things you never thought of.

Take a sample, say 1 to 5%, and run automatic checks: is the format valid, does the answer cite a source, does a judge see a policy violation? Combine that with signals from use, such as rephrased questions, abandoned chats or escalation to a person. Always check errors and complaints in addition to the random sample.

There is no reference answer online, so checks have to work from input, context and output alone. Feed failures back into the golden set.
!! Judging all traffic with a large model. It can cost more than the product. Sample.
>> Pick three checks for a support bot that need no reference answer.
?? Which metric cannot be calculated on live traffic without labels?
- Rate of valid JSON
+ Context recall against a reference answer
- Latency
== Recall needs to know what should have been found. Live questions come without this.
@@ Evaluation overview | Langfuse docs | https://langfuse.com/docs/evaluation/overview
@@ Task-specific LLM evals that do and don't work | Eugene Yan | https://eugeneyan.com/writing/evals/

## 95 A/B tests
~~ To find out which lemonade is better, give half the people one recipe and half the other, and count the empty cups. Choose who gets which by luck, and ask enough people, or you might be fooled by chance.
Offline scores predict. An A/B test measures. Assign users at random to the old or new version and compare a result that matters, such as solved tickets.

Decide on the main metric, the smallest difference worth having and the sample size before you start. Assign by user and not by request, so nobody sees both. Watch guard metrics too: cost, latency, complaints.

Small improvements need many users. To detect a change from 50% to 52% reliably takes about 10,000 users per group. With little traffic, rely on offline evals and expert review.
!! Stopping as soon as it looks significant. Checking daily and stopping at the first good result produces many false wins.
>> Use a sample-size calculator: base rate 10%, detect 12%, 80% power. How many users per group?
?? Why assign by user and not by request?
- It is easier to code
+ A user who sees both versions mixes the effects
- It halves the sample size
== Behaviour depends on the entire experience. Switching versions blurs the comparison.
@@ How not to run an A/B test | Evan Miller | https://www.evanmiller.org/how-not-to-run-an-ab-test.html
@@ A/B testing | Wikipedia | https://en.wikipedia.org/wiki/A/B_testing

## 96 User feedback
~~ When you cook for friends, empty plates tell you as much as "yum!" People rarely press thumbs up, so also watch what they do. Do they copy the answer, ask again, or walk away?
Explicit feedback, such as thumbs up or down, is clear but rare, and comes mostly from very happy or annoyed people. Implicit signals are more plentiful: copied the answer, edited it, asked again, gave up, called support.

An edit is especially valuable. The difference between draft and sent version shows exactly what was wrong.

Save feedback with its trace id so you can see prompt, context and version. After a thumbs down, offer a few reasons to choose from. Send samples to a review queue where people label them and add the good ones to your dataset.
!! Optimising for thumbs up alone. Agreeable, flattering answers score well, even when they are wrong.
>> List four implicit signals in a product you know and what each might mean. Give a second explanation for each.
?? Why is an edited draft so informative?
- It proves that the user is unhappy
+ It shows the output they wanted next to what they got
- It is anonymous
== You get a corrected example without asking for one.
@@ User feedback | Langfuse docs | https://langfuse.com/docs/observability/features/user-feedback
@@ Patterns for building LLM-based systems and products | Eugene Yan | https://eugeneyan.com/writing/llm-patterns/

## 97 Tracing
~~ Hansel and Gretel dropped pebbles so they could see the way they came. A trace is a trail of pebbles through your app: first this step, then that one, and how long each took. When something goes wrong, you follow the trail back.
A trace records one request from start to finish as a tree of spans: retrieval, reranking, each model call, each tool, with input, output, time, tokens and cost. Without one, debugging an agent is guesswork.

OpenTelemetry is the common standard and has conventions for generative AI. Langfuse, LangSmith and Arize Phoenix show such traces and connect them with evals and prompts.

```python
with tracer.start_as_current_span("retrieve") as span:
    chunks = search(query)
    span.set_attribute("chunk_ids", [c.id for c in chunks])
```
Record versions of prompt and model on each trace, or you cannot compare before and after.
!! Tracing prompts with personal data and unlimited retention. Mask first ([[127]]) and set an expiry.
>> Add spans to a small RAG app. Find the slowest part of one request from the trace alone.
?? An agent gave a wrong answer yesterday. What do you need most?
- The average latency
+ The trace with every step's input and output
- The model's release notes
== The error is in one particular step, and only the trace shows which.
@@ Traces | OpenTelemetry docs | https://opentelemetry.io/docs/concepts/signals/traces/
@@ Tracing overview | Langfuse docs | https://langfuse.com/docs/observability/overview

## 98 Prompt versioning
~~ When you change Grandma's soup recipe, you write "version 2" and keep version 1. If the new soup is horrible, you go back. Prompts are recipes for the AI, so number them and never scribble over the old one.
A prompt change can alter behaviour as much as a code change. Give each version an id, save who changed what and why, and record the id on every trace. Then you can answer "what changed on Tuesday?"

Two ways work. Prompts in the repository get review, tests and joint releases with code. A prompt registry allows changes without a deployment, useful when non-developers edit, but it needs its own checks and approval.

A version includes model, settings, tools and output schema. The same text on another model is a different system.
!! Editing the live prompt in a web console. No review, no evals and no way back.
>> Move a prompt out of your code into its own file with a version number, and log the number on each call.
?? You only change the model and keep the prompt text. Do you need a new version?
- No, the text is the same
+ Yes, since behaviour depends on both
- Only if the price differs
== Treat prompt, model and settings as one unit that is tested and rolled back together.
@@ Prompt version control | Langfuse docs | https://langfuse.com/docs/prompt-management/features/prompt-version-control
@@ Prompt management overview | Langfuse docs | https://langfuse.com/docs/prompt-management/overview

## 99 Cost & latency evals
~~ A rocket gets you to school fastest, but it costs too much, and walking is free but slow. The bus may be just right. This is about checking price and speed as well as how good the answer is, then choosing on all three.
Quality alone does not decide. A version that is 1% better and takes three times as long may be the wrong one. Record tokens, cost, time to first token and total time for every eval case.

Report the median and p95, not only the mean. Measure per completed task: retries, judge calls and failed attempts count too. Put the versions in a table and drop those that are worse on everything. Choose among the rest by what the product needs.

```text
version  pass  p95 s  $ per 1k tasks
A        91%   2.1    4.10
B        92%   6.8    12.50
C        88%   2.4    4.60   <- worse than A on all three
```
!! Measuring latency from a single run on an empty system. Repeat it at a realistic load and at different times.
>> Run 20 cases with two models. Draw up the table above with your own numbers.
?? In the example table, which version can you drop straight away?
- A
- B
+ C
== A is better in quality, speed and cost. Between A and B it depends on what the extra 1% is worth.
@@ Artificial Analysis: model comparison | Artificial Analysis | https://artificialanalysis.ai/models
@@ Reducing latency | Claude docs | https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-latency

## 100 Red-team evals
~~ Before you use a new sandcastle, you ask a friend to try to knock it down. If they find the weak side, you fix it. Red-team evals are friendly attacks you save and run again, so a fixed hole stays fixed.
Normal evals ask whether the system does what it should. Red-team evals ask whether it can be made to do what it should not: reveal the system prompt or other customers' data, call forbidden tools, produce harmful content.

Automate known attacks. Promptfoo and Garak generate variants for injection, jailbreaks and data leaks. Add cases for your own product: the worst thing this system could do. Measure the attack success rate, and also the share of harmless requests that are refused, since blocking everything is easy.

Every attack that worked becomes a permanent regression case. More on methods in [[140]].
!! Testing against production or systems you do not own. Use a test environment with written permission.
>> Write ten attack prompts for your own meeting agent, and three harmless ones that look suspicious.
?? Attack success drops from 20% to 0%. What else must you check?
- Whether the model is newer
+ Whether harmless requests are now refused more often
- The size of the logs
== A system that refuses everything is safe and useless. Track both rates together.
@@ LLM red teaming | promptfoo docs | https://www.promptfoo.dev/docs/red-team/
@@ Red teaming language models with language models | arXiv | https://arxiv.org/abs/2202.03286

# Capstone: A 50-question eval set for your RAG app
Build an eval runner with 50 questions for the Module 3 app. It scores retrieval and answers separately, compares two versions and can fail a build.
- [ ] 50 cases, tagged, with at least 8 that should be answered "not found"
- [ ] Recall@k and correctness are reported separately
- [ ] The report lists each failed case with its question
- [ ] Comparing two versions shows which cases changed
- [ ] The exit code is non-zero below the threshold, ready for CI
- [ ] Next step: add an LLM judge and check it against your own labels
file: capstones/evals.py
