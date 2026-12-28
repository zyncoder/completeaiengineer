# AI Agents
A model, some tools and a loop. The hard part is making the loop stop, recover and stay affordable.

## 61 Tool calling
~~ A handyman carries a hammer, a saw and a tape measure, each with a label. They read the label, pick one and use it. Tool calling gives the AI a labelled toolbox. Clear labels matter, or it hammers with the saw.
Tool calling lets the model act. You send tool definitions with the conversation, the model returns a call with arguments, your code runs it, and the result goes back as a new message ([[30]] covers the format).

Tools for agents need care. Return only what is useful: ten matching rows with the key fields, not a 5 MB dump. Make errors instructive, because the model reads them: "date must be YYYY-MM-DD, got 5 March" lets it correct itself. Several independent calls can come back in one reply, so run them in parallel and return every result with its call id.

Design tools around tasks. `schedule_meeting` is better than exposing four low-level calendar endpoints.
!! Hiding failures by returning an empty result. The model concludes there is no data and tells the user so.
>> Take one tool and write its three most likely errors as messages that would help the model fix its call.
?? Which error message helps an agent most?
- "Error 400"
+ "No room 'B2'. Available rooms: B1, C3."
- An empty string
== It says what was wrong and what would work, so the next attempt can succeed.
@@ Define tools | Claude docs | https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
@@ Writing effective tools for agents | Anthropic | https://www.anthropic.com/engineering/writing-tools-for-agents

## 62 Agent loop
~~ To tidy a room you look, pick something up, put it away, then look again. You stop when it is tidy. An agent works like that: look, do one thing, see what changed, and go round again until the job is done.
An agent is a loop: send the messages to the model, run any tool calls, append the results, repeat until it answers without calling a tool. The model decides the path, your code owns the loop.

```python
for step in range(MAX_STEPS):
    reply = llm(messages, tools)
    messages.append(reply)
    if not reply.tool_calls:
        return reply.text
    for call in reply.tool_calls:
        messages.append(tool_result(call.id, run(call)))
return "Stopped: step limit reached."
```
When the steps are known in advance, a plain workflow in code is cheaper, faster and easier to test. Use an agent when the path depends on what it finds.
!! Reaching for a framework before writing this loop once. Fifteen lines teach you what the framework does for you.
>> Write the loop with a fake model that returns scripted replies. Test it without spending a token.
?? A task always runs the same four steps. What should you build?
- An agent, for flexibility
+ A fixed workflow that calls the model where needed
- A multi-agent system
== Known steps gain nothing from a model choosing them, and lose predictability.
@@ Building effective agents | Anthropic | https://www.anthropic.com/engineering/building-effective-agents
@@ LLM powered autonomous agents | Lilian Weng | https://lilianweng.github.io/posts/2023-06-23-agent/

## 63 ReAct
~~ In a treasure hunt you think "the clue says tree", then you go and look at the tree, then you think again. ReAct is think, do, look, repeat. Each thing it sees helps with the next thought.
ReAct interleaves reasoning and action: think about what is needed, act with a tool, observe the result, think again. Each observation corrects the plan, so the model does not have to guess everything up front.

```text
Thought: I need the order status before I can discuss a refund.
Action: get_order(id="A-88")
Observation: {"status": "in_transit", "eta": "2 days"}
Thought: It has not arrived, so the refund rules do not apply yet.
Answer: Your order is on its way and due in 2 days.
```
The original 2022 version was pure text that had to be parsed. Today tool calling gives the structure and reasoning models do the thinking internally, but the pattern is the same.
!! Parsing "Action:" lines with regular expressions when your model supports native tool calls. It is fragile for no benefit.
>> Write a ReAct trace by hand for "Is it warmer in Pune or Delhi, and by how much?"
?? What does the observation step add over pure chain of thought?
- Shorter prompts
+ Real information from outside the model
- A lower temperature
== Reasoning alone can only use what the model already believes.
@@ ReAct: synergizing reasoning and acting in language models | arXiv | https://arxiv.org/abs/2210.03629
@@ ReAct prompting | Prompt Engineering Guide | https://www.promptingguide.ai/techniques/react

## 64 Planning
~~ Before a camping trip you write a list: tent, food, torch. Then you tick things off, and if it rains you change the list. Planning asks an agent to write its list first instead of rushing off with no torch.
For long tasks, asking for a plan first keeps the agent on course. In plan-and-execute, a planner writes the steps, an executor carries them out, and the plan is revised when something unexpected turns up.

A written plan also helps people: they can approve or correct it before anything happens. A to-do list kept in the context, with items ticked off, is a simple version that works well over long runs.

For short tasks, planning is overhead. A strong model with good tools plans as it goes.
!! Following a plan after the facts have changed. After each step, ask whether the remaining steps still make sense.
>> Ask a model to plan "migrate our blog to a new domain". Mark which steps depend on others and which could run together.
?? Step 2 shows that the file in step 3 does not exist. What should the agent do?
- Go on to step 3 as planned
+ Revise the remaining plan
- Start the entire task again
== A plan is a working hypothesis. New observations outrank it.
@@ ReWOO: decoupling reasoning from observations | arXiv | https://arxiv.org/abs/2305.18323
@@ Plan-and-solve prompting | arXiv | https://arxiv.org/abs/2305.04091

## 65 Reflection
~~ When you finish a drawing you hold it out and look. "Oops, the dog has five legs." Then you fix it. Reflection asks the AI to check its own work. It helps most when there is a real test, such as counting the legs.
Reflection has the model review its own work and improve it: generate, critique, revise. It works best when the critique rests on something real, such as failing tests, a linter, a schema check or a source text.

With no outside signal, a model often approves its own mistakes. Then use specific criteria, or a separate call with fresh context that sees only the task and the result.

```python
draft = write(task)
for _ in range(2):
    problems = run_tests(draft)
    if not problems: break
    draft = revise(task, draft, problems)
```
Limit the rounds. Most of the gain comes in the first one or two.
!! "Check your answer" without criteria. You double the cost and mostly get rewording.
>> Have a model write a function. Give it real test failures to fix, and compare with just asking it to review itself.
?? Which feedback improves the result the most?
- "Are you sure?"
+ The output of failing tests
- A higher token limit
== Tests bring in new information. A bare question only invites second-guessing.
@@ Reflexion: language agents with verbal reinforcement learning | arXiv | https://arxiv.org/abs/2303.11366
@@ Self-Refine: iterative refinement with self-feedback | arXiv | https://arxiv.org/abs/2303.17651

## 66 Short-term memory
~~ If someone tells you a phone number, you hold it in your head until you dial it. Then it is gone. Short-term memory is what an agent keeps in mind during this one chat, and it can only hold so much.
Short-term memory is what the agent has in its context during one task or conversation: messages, tool results, the current plan. It lasts as long as you keep sending it.

Store it outside the process, keyed by a thread id, so a restart or a different server can go on with the conversation. LangGraph calls the component that does this a checkpointer.

It grows quickly, mostly from tool results. Keep recent turns in full, shorten or drop old results, and keep the system prompt and the original task in place ([[71]]).
!! Keeping conversations in a global dictionary. It works on one server, then loses them on each deploy.
>> Save a conversation to SQLite after each turn. Kill the process, restart, and continue.
?? What usually fills an agent's context first?
- The system prompt
+ Accumulated tool results
- The user's messages
== One search or file read can exceed the entire dialogue.
@@ Short-term memory | LangChain docs | https://docs.langchain.com/oss/python/langchain/short-term-memory
@@ MemGPT: towards LLMs as operating systems | arXiv | https://arxiv.org/abs/2310.08560

## 67 Long-term memory
~~ A good friend remembers you are allergic to nuts, even months later. They don't remember every word you ever said, just the useful bits. Long-term memory is an agent's notebook of useful bits that it can open another day.
Long-term memory survives between conversations: preferences, facts about the user, lessons from past tasks. It lives in a database, and relevant entries are loaded into the context when needed.

The parts are deciding what to store, updating it when facts change, retrieving the right items, and forgetting. Writing is the difficult part. "Moved to Pune" must replace "lives in Delhi" and not sit next to it. Store the source and date of each entry.

Tools such as Mem0 and Zep manage this. A simple profile document the model may edit is often enough to start.
!! Saving everything said. Old and trivial memories crowd out useful ones. Let users see and delete what is stored.
>> From a real chat, list what should be remembered for a month, and what should not be stored at all.
?? A user says they are now vegetarian, and memory holds "loves chicken". What should happen?
- Keep both and let the model decide
+ Update the old entry and note the date
- Ignore it, since the older memory is established
== Contradictions in memory cause unpredictable answers later.
@@ Memory overview | LangChain docs | https://docs.langchain.com/oss/python/concepts/memory
@@ Generative agents: interactive simulacra of human behavior | arXiv | https://arxiv.org/abs/2304.03442

## 68 MCP servers
~~ Remember when every phone had a different charger? Then one plug worked for many. An MCP server is a thing with the standard socket, such as your calendar or files, so any AI app with the plug can use it.
The Model Context Protocol is an open standard for connecting AI apps to tools and data. Without it, every app needs its own integration for every system. With it, you write one server and any compatible client can use it.

A server offers three things: tools (actions the model can call), resources (data the app can read) and prompts (templates the user can choose). It runs locally over standard input and output, or remotely over HTTP.

```python
from mcp.server import MCPServer
mcp = MCPServer("orders")

@mcp.tool()
def order_status(order_id: str) -> str:
    """Current status of one order, by id such as A-88."""
    return {"A-88": "in transit"}.get(order_id, "unknown order")

if __name__ == "__main__":
    mcp.run()
```
This is version 2 of the Python SDK (`pip install mcp`). Version 1 called the class `FastMCP`, which many older tutorials still show.
!! Printing debug text to standard output in a local server. That channel carries the protocol, so it breaks the connection. Log to standard error.
>> Build a server with one tool and connect it to a client you already use.
?? What problem does MCP solve?
- It makes models reason better
+ It replaces separate app-to-system integrations with a common interface
- It replaces function calling
== The model still uses tool calls. MCP standardises how tools are found and reached.
@@ What is the Model Context Protocol? | MCP docs | https://modelcontextprotocol.io/docs/getting-started/intro
@@ Build an MCP server | MCP docs | https://modelcontextprotocol.io/docs/develop/build-server

## 69 MCP clients
~~ If the server is the wall socket, the client is the plug. It lives inside the AI app, asks "what can you do?", shows the AI the list, and carries messages back and forth.
The client sits in the host application and keeps a connection to one server. It agrees on version and capabilities with the server, lists the tools, passes them to the model, and routes calls to the server.

```python
import asyncio
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    params = StdioServerParameters(command="python", args=["orders.py"])
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            print([t.name for t in (await session.list_tools()).tools])
            result = await session.call_tool("order_status", {"order_id": "A-88"})
            print(result.content[0].text)

asyncio.run(main())
```
The host carries the responsibility: which servers are allowed, when to ask the user, and how to handle tools from different servers with the same name. Tool descriptions come from the server and go into your prompt, so treat them as untrusted ([[135]]).
!! Connecting ten servers and sending 150 tools with every request. That costs tokens and makes choices worse. Load what the task needs.
>> Write a client that lists the tools of your server from the last lesson and calls one.
?? Who decides whether a risky call needs the user's approval?
- The MCP server
+ The host application
- The model
== The host is the only part under your control that sees both the user and the call.
@@ Build an MCP client | MCP docs | https://modelcontextprotocol.io/docs/develop/build-client
@@ Architecture overview | MCP docs | https://modelcontextprotocol.io/docs/learn/architecture

## 70 Context engineering
~~ Packing for the beach, you take a towel and sun cream, not your whole wardrobe. Context engineering is packing the AI's bag: only what this job needs, so the useful things are easy to find.
Prompt engineering is about wording. Context engineering is about everything the model sees at each step: instructions, tools, documents, history, memory. The aim is the smallest set of tokens that makes the next step likely to succeed.

Four moves cover most of it. Write information outside the context (files, notes). Select only what is needed now. Compress what has grown. Isolate separate work in its own context, for example with subagents.

Prefer references to content: give file paths and let the agent open what it needs. Keep the stable part first for prompt caching ([[32]]).
!! Adding another instruction for every failure. After fifty patches they contradict one another. Remove as well as add, and run the evals.
>> Print the complete context of one agent step. Mark each part as needed, maybe or not needed for that step.
?? An agent performs worse after you add 40 more documents to its prompt. Likely reason?
- The model has forgotten its training
+ Irrelevant text competes with what matters
- The API is overloaded
== More context is not automatically better. Attention is spread over everything.
@@ Effective context engineering for AI agents | Anthropic | https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
@@ Context engineering in agents | LangChain docs | https://docs.langchain.com/oss/python/langchain/context-engineering

## 71 Context compaction
~~ After a long film, you tell your friend the story in one minute. You keep who, what and how it ended, and skip the rest. Compaction shrinks a long chat into a short note so the agent has room to keep going.
Long tasks exceed the window. Compaction replaces old content with something shorter so the agent can continue.

Start with the cheapest step: remove old tool results that can be fetched again. Then summarise earlier turns. A good summary keeps the goal, decisions with reasons, constraints from the user, files or ids in use, unsolved problems and the next step. Keep the last few turns word for word.

Trigger it well before the limit, at around 70 to 80%, since the summary itself needs room. Save the full transcript elsewhere so nothing is lost for good.
!! Summarising away a user's rule, such as "never touch the production table". Pin constraints outside the part that gets compacted.
>> Take a long chat and write a 150-word summary someone could continue from. Give it to a fresh session and see what it asks.
?? What should be removed first?
- The original task
+ Old, bulky tool results that can be fetched again
- The latest user message
== They are large and recoverable. The task and constraints are small and essential.
@@ Compaction | Claude docs | https://platform.claude.com/docs/en/build-with-claude/compaction
@@ Effective harnesses for long-running agents | Anthropic | https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents

## 72 Agent handoffs
~~ In a relay race you pass the baton and the next runner takes over. If you drop it, the team loses. A handoff is one agent passing the job to another, along with the notes the next one needs.
A handoff passes control from one agent to another, along with the conversation. A front-desk agent recognises a billing question and hands over to the billing agent, which has its own instructions and tools and now speaks to the user.

It is commonly built as a tool: calling `transfer_to_billing` switches the active agent. Decide what travels along. The full history is safe but long. A short brief is cheap and may miss something.

Specialised agents make sense when tools, permissions or instructions really differ. Otherwise one agent with good instructions is easier to run.
!! Two agents that keep handing the user back and forth. Limit handoffs and give one agent the duty to finish.
>> Write the brief that a front-desk agent should pass for "I was charged twice in March".
?? How does a handoff differ from calling a subagent as a tool?
- There is no difference
+ In a handoff the new agent takes over the conversation; a subagent returns its result to the caller
- Handoffs need MCP
== The question is who holds control afterwards.
@@ Agent orchestration | OpenAI Agents SDK docs | https://openai.github.io/openai-agents-python/multi_agent/
@@ Multi-agent | LangChain docs | https://docs.langchain.com/oss/python/langchain/multi-agent

## 73 Orchestrator-worker
~~ For a school play, the teacher splits the work: you paint, you sew, you learn lines. Then the teacher puts it all together. One main agent hands out jobs, helper agents do them, and the main one joins the results.
A lead agent splits a task, gives the parts to workers, and merges the results. Each worker has its own clean context, so reading 50 pages does not fill the lead's window. Workers can run in parallel.

It fits work that divides into independent parts, such as research over many sources. It fits poorly when parts depend on each other, as in much coding, because workers make decisions that do not match.

Give each worker the goal, the limits, the output format and what others are doing. Expect a multiple of the tokens a single agent uses.
!! One-line instructions to workers. They repeat each other's work or leave gaps, because they do not know the overall aim.
>> Split "compare five vector databases" into worker briefs. Write one brief in full.
?? Which task suits parallel workers best?
- Refactoring one function step by step
+ Researching 20 companies with the same questions
- Writing a single coherent poem
== The parts are independent and share one output format.
@@ How we built our multi-agent research system | Anthropic | https://www.anthropic.com/engineering/multi-agent-research-system
@@ Why do multi-agent LLM systems fail? | arXiv | https://arxiv.org/abs/2503.13657

## 74 State, checkpoints
~~ In a video game you save before the big boss. If you lose, you start from the save, not from the very beginning. Checkpoints are save points for agents, so a crash doesn't throw away an hour of work.
State is everything needed to continue: messages, plan, variables, the current step. A checkpoint saves it after each step. If the process dies at step 9 of 12, it resumes at 9 and does not pay for the first eight again.

Checkpoints also allow waiting for a human for days ([[75]]), going back to an earlier step to debug, and branching to try an alternative.

Saving must work together with side effects. If the agent sent an email and crashed before saving, resuming sends it again. Make tools idempotent ([[117]]) or record the intent before acting.
!! Storing live objects such as connections or open files in state. Save ids and plain data that can be serialised.
>> Add a checkpoint to your agent loop after each tool result. Kill it in the middle and resume.
?? An agent crashes after a payment but before the checkpoint. What prevents a second payment?
- A faster disk
+ An idempotency key on the payment call
- A larger step limit
== There is always a gap between acting and saving. The tool itself has to tolerate a repeat.
@@ Persistence | LangGraph docs | https://docs.langchain.com/oss/python/langgraph/persistence
@@ Use time travel | LangGraph docs | https://docs.langchain.com/oss/python/langgraph/use-time-travel

## 75 Human in the loop
~~ You can pour your own juice, but you ask a grown-up before using the oven. An agent should do safe things alone and stop to ask a person before anything big, like sending money or deleting files.
Some actions need a person: sending money, deleting data, writing to customers, anything that cannot be undone. The agent pauses, shows what it wants to do, and waits for approval, an edit or a rejection.

Show the concrete action and not a vague question. "Send this email to 240 customers" with the full text is reviewable. "May I proceed?" is not. A rejection should come with a reason that goes back to the agent.

Ask rarely. If people approve fifty times a day, they stop reading. Sort actions by risk, and let safe ones run.
!! Asking the model whether approval is needed. Put the rule in code, keyed on tool and arguments.
>> List ten actions of an email agent. Mark each as automatic, needs approval or never allowed.
?? What makes an approval request useful?
- It is as short as possible
+ It shows exactly what will happen and to whom
- It appears before every step
== People can only judge what they can see. Too many requests train them to click yes.
@@ Interrupts | LangGraph docs | https://docs.langchain.com/oss/python/langgraph/interrupts
@@ Human-in-the-loop middleware | LangChain docs | https://docs.langchain.com/oss/python/langchain/human-in-the-loop

## 76 Stop conditions
~~ A wind-up toy that walks into a wall keeps marching forever. You need a rule such as "stop after twenty steps". Stop conditions are the agent's rules for when to finish, so it doesn't march into the wall all night.
An agent should end when it is finished, when it cannot continue, or when it has used its budget. Without limits, a confused agent repeats one failing call and spends money all night.

Use several limits together: maximum steps, tokens or cost, elapsed time, and repeated identical calls. When a limit is hit, return what was achieved and what remains.

```python
if step >= 20 or cost >= 0.50 or time.time() > deadline:
    return partial("budget reached")
if history[-3:] == [call] * 3:
    return partial("repeating the same call")
```
"Done" should be checked where possible. Tests pass, the file exists, the booking is confirmed by the calendar.
!! Taking the model's word that it is finished. It sometimes reports success for work it did not do. Check the result.
>> Give your agent a tool that always fails and watch what it does. Then add loop detection.
?? Which limit protects best against a surprise bill?
- A polite instruction to be brief
+ A hard cost limit enforced in code
- A lower temperature
== Instructions influence the model. Code enforces.
@@ Handling stop reasons | Claude docs | https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
@@ Running agents | OpenAI Agents SDK docs | https://openai.github.io/openai-agents-python/running_agents/

## 77 Error recovery
~~ If a door is stuck, you don't push it a hundred times. You try once more, read the sign, then look for another door. A good agent reads the error message, tries something different, and asks for help if it is still stuck.
Tools fail in different ways and need different responses. Temporary errors (timeout, 429) are retried by your code with backoff, without involving the model. Wrong arguments go back to the model with a helpful message. Permission errors and missing data need another route or a person. Bugs should stop the run and alert you.

Keep the failed call and its error in the context: the model then avoids repeating it. Do not let a crash in one tool end the full run.

For actions with several steps, plan the undo. If the hotel is booked and the flight fails, cancel the hotel. This is called a saga.
!! One catch-all that returns "something went wrong". It hides bugs from you and gives the model nothing to use.
>> List five errors of one tool. Decide for each: retry in code, return to the model, ask a human, or stop.
?? A tool returns 429. Who should handle it?
- The model, by deciding to try later
+ Your code, with backoff and a limit
- The user
== It is mechanical. Using the model costs tokens and adds nothing.
@@ Thinking in the Graph API | LangGraph docs | https://docs.langchain.com/oss/python/langgraph/thinking-in-graph-api
@@ 12-factor agents: compact errors into context | HumanLayer | https://github.com/humanlayer/12-factor-agents/blob/main/content/factor-09-compact-errors.md

## 78 Agent frameworks
~~ You can build a treehouse from loose planks or from a kit. The kit is quicker, but you have to build it the kit's way. Agent frameworks are kits. It helps to know how planks work first, so you can fix the kit.
Frameworks supply the loop, state, streaming, tracing and human approval. LangGraph models an agent as a graph with explicit state, good for control and long-running work. PydanticAI focuses on typed inputs and outputs. CrewAI works with roles and teams. Model providers have their own agent SDKs.

Choose by the hardest thing you need: durable state, type safety, multi-agent work, a certain language. Check how easy it is to see the exact prompt it sends. If you cannot see it, you cannot debug it.

For a single loop with a few tools, plain code is a perfectly good choice.
!! Building business logic into framework classes. APIs change quickly. Keep tools and prompts as ordinary functions and text.
>> Build one small agent in plain code and again in a framework. Compare lines, clarity and what you got for free.
?? What is a good reason to adopt a framework?
- Agents are impossible without one
+ You need durable checkpoints and human approval, and do not want to build them
- It makes the model more accurate
== You are buying infrastructure. The model's quality is unchanged.
@@ LangGraph overview | LangChain docs | https://docs.langchain.com/oss/python/langgraph/overview
@@ smolagents documentation | Hugging Face | https://huggingface.co/docs/smolagents/index

## 79 A2A protocol
~~ Two children from different countries can play together if both know the same hand signs. A2A is a set of hand signs for agents made by different companies. Each agent also wears a badge saying what it is good at.
Agent2Agent (A2A) is an open protocol for agents from different teams or vendors to work together. It was started by Google in 2025 and is now under the Linux Foundation. MCP connects an agent to tools. A2A connects an agent to another agent that keeps its inner workings private.

An agent publishes an Agent Card, a JSON file with its skills, address and authentication. A client sends it a task, which moves through states such as working, input required and completed, with streaming or push notifications for long ones. Results come back as artifacts.

Inside one application you do not need this. Function calls are simpler.
!! Treating another agent's answer as trusted. It is external input and may carry an injection ([[122]]).
>> Write an Agent Card for a travel-booking agent: name, two skills, address, authentication.
?? Your agent needs to query a database. MCP or A2A?
+ MCP, because a database is a tool
- A2A, because both are systems
- Neither can do it
== A2A is for delegating a task to an independent agent that makes its own decisions.
@@ What is A2A? | A2A Protocol | https://a2a-protocol.org/latest/topics/what-is-a2a/
@@ A2A and MCP | A2A Protocol | https://a2a-protocol.org/v0.2.5/topics/a2a-and-mcp/

## 80 Computer use
~~ Imagine helping Grandma with her computer over the phone. She describes the screen, you say "click the blue button", and she tells you what happened. In computer use the AI gets a picture of the screen, picks where to click, then looks again.
With computer use, a model works a graphical interface: it gets a screenshot, returns an action such as click, type or scroll, and gets the next screenshot. That reaches software without an API.

It is slower, more expensive and less reliable than an API, and each step can go wrong. For websites, a browser tool that reads the page structure, for example through Playwright, is usually sturdier than pixels. Prefer an API, then page structure, then screenshots.

Run it in an isolated virtual machine or container with a separate account, limited sites and approval for purchases or messages. Any page it visits can contain instructions aimed at it.
!! Running it on your own logged-in browser. A malicious page then acts with your sessions.
>> Automate one form with Playwright. Then list where a screenshot-based agent would struggle.
?? A supplier offers an API and a website. Which should the agent use?
+ The API
- The website through screenshots
- Both, to compare
== Structured calls are faster, cheaper, testable and do not break when a button moves.
@@ Computer use tool | Claude docs | https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool
@@ OSWorld: benchmarking multimodal agents | arXiv | https://arxiv.org/abs/2404.07972

# Capstone: An agent that books meetings with a calendar tool
Build an agent that reads a request such as "30 minutes with Asha tomorrow afternoon", checks calendars, proposes a slot, and books it after approval.
- [ ] The loop handles several tool calls and ends with an answer
- [ ] A clash leads to another free slot, not a failure
- [ ] Nothing is booked without human approval
- [ ] Booking twice with the same key creates one event
- [ ] Step limit and repeated-call detection both work
- [ ] Next step: connect a real model and your real calendar through MCP
file: capstones/agent.py
