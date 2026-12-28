"""One small client for any OpenAI-compatible server, plus an offline stand-in.

Works with hosted APIs, vLLM and Ollama. Set these to use a real model:
    LLM_BASE_URL=http://localhost:11434/v1  LLM_MODEL=llama3.2  LLM_API_KEY=...
Without LLM_BASE_URL every capstone runs offline with scripted replies.
"""
import json
import os
import time
import urllib.request

BASE_URL = os.environ.get("LLM_BASE_URL", "").rstrip("/")
MODEL = os.environ.get("LLM_MODEL", "offline-demo")
API_KEY = os.environ.get("LLM_API_KEY", "none")
ONLINE = bool(BASE_URL)


def estimate_tokens(text):
    """Rough guess: 4 bytes per token. Use the model's tokenizer for real numbers."""
    return max(1, len(text.encode()) // 4)


def _post(body, base_url=None, timeout=60):
    req = urllib.request.Request(
        f"{base_url or BASE_URL}/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {API_KEY}"},
    )
    return urllib.request.urlopen(req, timeout=timeout)


def stream(messages, base_url=None, model=None, **options):
    """Yield text pieces, then one dict with token usage if the server reports it."""
    body = {"model": model or MODEL, "messages": messages, "stream": True,
            "stream_options": {"include_usage": True}, **options}
    with _post(body, base_url) as resp:
        for raw in resp:
            line = raw.decode().strip()
            if not line.startswith("data:"):
                continue
            payload = line[5:].strip()
            if payload == "[DONE]":
                return
            event = json.loads(payload)
            for choice in event.get("choices", []):
                if text := choice.get("delta", {}).get("content"):
                    yield text
            if event.get("usage"):
                yield event["usage"]


def chat(messages, tools=None, **options):
    """One full reply as a message dict: {"role", "content", "tool_calls"?}."""
    body = {"model": MODEL, "messages": messages, **options}
    if tools:
        body["tools"] = [{"type": "function", "function": t} for t in tools]
    with _post(body) as resp:
        return json.load(resp)["choices"][0]["message"]


def offline_stream(reply, delay=0.01):
    """Pretend to be a model: send a fixed reply word by word."""
    for word in reply.split(" "):
        time.sleep(delay)
        yield word + " "
