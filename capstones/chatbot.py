"""Module 2 capstone: streaming CLI chatbot with a token counter.

    python3 capstones/chatbot.py          chat (offline replies unless LLM_BASE_URL is set)
    python3 capstones/chatbot.py check    run the checks
"""
import os
import sys
import time

import llm

SYSTEM = {"role": "system", "content": "You are a concise tutor. If you are unsure, say so."}
# Dollars per million tokens. Set these from your provider's current price page.
PRICE_IN = float(os.environ.get("PRICE_IN", 0))
PRICE_OUT = float(os.environ.get("PRICE_OUT", 0))


def tokens(messages):
    return sum(llm.estimate_tokens(m["content"]) + 4 for m in messages)


def fit(system, history, budget):
    """Drop the oldest turns until everything fits. The system prompt and last message stay."""
    kept = list(history)
    while len(kept) > 1 and tokens([system, *kept]) > budget:
        kept.pop(0)
        while len(kept) > 1 and kept[0]["role"] != "user":
            kept.pop(0)  # never start with an answer whose question is gone
    return [system, *kept]


def turn(history, source, budget=4000, out=sys.stdout, clock=time.perf_counter):
    """Stream one reply and return (text, stats)."""
    messages = fit(SYSTEM, history, budget)
    start, first, text, usage, cancelled = clock(), None, "", None, False
    try:
        for piece in source(messages):
            if isinstance(piece, dict):
                usage = piece
                continue
            first = first or clock()
            text += piece
            out.write(piece)
            out.flush()
    except KeyboardInterrupt:
        cancelled = True
    in_tok = usage["prompt_tokens"] if usage else tokens(messages)
    out_tok = usage["completion_tokens"] if usage else llm.estimate_tokens(text)
    return text, {
        "in": in_tok, "out": out_tok, "exact": bool(usage), "cancelled": cancelled,
        "ttft": (first or clock()) - start, "total": clock() - start,
        "cost": (in_tok * PRICE_IN + out_tok * PRICE_OUT) / 1e6,
    }


def offline(messages):
    return llm.offline_stream(f"(offline demo) You said: {messages[-1]['content']}. "
                              "Set LLM_BASE_URL to talk to a real model.", delay=0.03)


def main():
    history, spent = [], 0.0
    print(f"model: {llm.MODEL}. Ctrl+C stops a reply, an empty line quits.")
    while True:
        try:
            question = input("\nyou> ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if not question:
            break
        history.append({"role": "user", "content": question})
        try:
            text, s = turn(history, llm.stream if llm.ONLINE else offline)
        except OSError as e:
            history.pop()
            print(f"request failed: {e}")
            continue
        if text:
            history.append({"role": "assistant", "content": text})
        else:
            history.pop()
        spent += s["cost"]
        print(f"\n[{'' if s['exact'] else '~'}{s['in']} in, {s['out']} out, first token {s['ttft']:.2f}s, "
              f"total {s['total']:.2f}s, session ${spent:.5f}{', cancelled' if s['cancelled'] else ''}]")


def check():
    import io
    out = io.StringIO()
    text, s = turn([{"role": "user", "content": "hi"}], lambda m: iter(["Hel", "lo", {"prompt_tokens": 9, "completion_tokens": 2}]), out=out)
    assert text == out.getvalue() == "Hello" and (s["in"], s["out"], s["exact"]) == (9, 2, True)

    long = [{"role": r, "content": f"{i} " + "word " * 50} for i in range(10) for r in ("user", "assistant")]
    long.append({"role": "user", "content": "last"})
    sent = fit(SYSTEM, long, 400)
    assert sent[0] is SYSTEM and sent[1]["role"] == "user" and sent[-1]["content"] == "last"
    assert tokens(sent) <= 400 and len(long) == 21, "history itself must not be changed"

    def interrupted(messages):
        yield "partial"
        raise KeyboardInterrupt
    text, s = turn(long, interrupted, out=out)
    assert text == "partial" and s["cancelled"]
    print("chatbot: all checks passed")


if __name__ == "__main__":
    check() if sys.argv[1:] == ["check"] else main()
