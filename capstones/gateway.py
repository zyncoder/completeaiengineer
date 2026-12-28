"""Module 6 capstone: mini LLM gateway with router, cache, fallback and circuit breaker.

    python3 capstones/gateway.py          demo with simulated providers
    python3 capstones/gateway.py check    run the checks
"""
import hashlib
import json
import sys
import time

import llm


class ProviderError(Exception):
    def __init__(self, status, message=""):
        super().__init__(f"{status} {message}")
        self.status = status
        self.retryable = status in (408, 429) or status >= 500


class Breaker:
    """Skip a provider after repeated failures, then let one trial call through."""

    def __init__(self, threshold=3, cooldown=30, clock=time.monotonic):
        self.threshold, self.cooldown, self.clock = threshold, cooldown, clock
        self.failures, self.opened = 0, None

    def allows(self):
        if self.opened is None:
            return True
        if self.clock() - self.opened >= self.cooldown:
            self.opened = self.clock()  # half-open: this caller tries, others keep waiting
            return True
        return False

    def record(self, ok):
        self.failures = 0 if ok else self.failures + 1
        if ok:
            self.opened = None
        elif self.failures >= self.threshold:
            self.opened = self.clock()


class Gateway:
    """routes: {"small": [provider, ...]} in order of preference.
    provider: {"name", "call"(messages) -> (text, in_tokens, out_tokens), "price": (in, out) per million}"""

    def __init__(self, routes, ttl=300, clock=time.monotonic, log=None):
        self.routes, self.ttl, self.clock = routes, ttl, clock
        self.cache, self.records, self.log = {}, [], log
        self.breakers = {p["name"]: Breaker(clock=clock) for ps in routes.values() for p in ps}

    @staticmethod
    def pick_route(messages):
        text = messages[-1]["content"].lower()
        hard = llm.estimate_tokens(text) > 500 or any(w in text for w in ("why", "prove", "plan", "debug", "compare"))
        return "large" if hard else "small"

    @staticmethod
    def cache_key(tenant, route, messages):
        # The tenant is part of the key, so customers can never see each other's answers.
        return hashlib.sha256(json.dumps([tenant, route, messages], sort_keys=True).encode()).hexdigest()

    def _record(self, start, **fields):
        fields["ms"] = round((self.clock() - start) * 1000, 1)
        self.records.append(fields)
        if self.log:
            self.log(fields)

    def complete(self, tenant, messages, route=None, cacheable=True):
        start, route = self.clock(), route or self.pick_route(messages)
        key = self.cache_key(tenant, route, messages)
        hit = self.cache.get(key)
        if cacheable and hit and hit[0] > self.clock():
            self._record(start, tenant=tenant, route=route, provider="cache", cache_hit=True, tokens=0, cost=0)
            return hit[1]
        errors = []
        for p in self.routes[route]:
            breaker = self.breakers[p["name"]]
            if not breaker.allows():
                errors.append(f"{p['name']}: skipped, circuit open")
                continue
            try:
                text, tin, tout = p["call"](messages)
            except ProviderError as e:
                errors.append(f"{p['name']}: {e}")
                if not e.retryable:
                    breaker.record(True)  # it answered: the request is at fault, not the provider
                    self._record(start, tenant=tenant, route=route, provider=p["name"], cache_hit=False, tokens=0, cost=0, error=str(e))
                    raise
                breaker.record(False)
                continue
            breaker.record(True)
            cost = (tin * p["price"][0] + tout * p["price"][1]) / 1e6
            self._record(start, tenant=tenant, route=route, provider=p["name"], cache_hit=False,
                         tokens=tin + tout, cost=round(cost, 7), fallback=bool(errors))
            if cacheable:
                self.cache[key] = (self.clock() + self.ttl, text)
            return text
        self._record(start, tenant=tenant, route=route, provider=None, cache_hit=False, tokens=0, cost=0, error="; ".join(errors))
        raise ProviderError(503, "all providers failed: " + "; ".join(errors))


class FakeProvider:
    """Simulated provider. Set .status to make it fail. Prices are made up for the demo."""

    def __init__(self, name, price, clock_sleep=0.0):
        self.name, self.price, self.status, self.calls, self.sleep = name, price, None, 0, clock_sleep

    def __call__(self, messages):
        self.calls += 1
        time.sleep(self.sleep)
        if self.status:
            raise ProviderError(self.status, "simulated")
        prompt = " ".join(m["content"] for m in messages)
        reply = f"{self.name} answers: {messages[-1]['content'][:40]}"
        return reply, llm.estimate_tokens(prompt), llm.estimate_tokens(reply)

    def entry(self):
        return {"name": self.name, "call": self, "price": self.price}


def user(text):
    return [{"role": "user", "content": text}]


def check():
    now = [0.0]
    a, b, big = FakeProvider("small-a", (0.1, 0.4)), FakeProvider("small-b", (0.2, 0.6)), FakeProvider("large-a", (3, 15))
    gw = Gateway({"small": [a.entry(), b.entry()], "large": [big.entry()]}, clock=lambda: now[0])
    assert gw.complete("t1", user("Hello")).startswith("small-a")
    assert gw.complete("t1", user("Why is the sky blue?")).startswith("large-a")
    gw.complete("t1", user("Hello"))
    assert gw.records[-1]["cache_hit"] and a.calls == 1
    gw.complete("t2", user("Hello"))
    assert a.calls == 2, "tenants must not share cache entries"
    now[0] += 301
    gw.complete("t1", user("Hello"))
    assert a.calls == 3, "entries must expire"

    a.status = 503
    for i in range(3):
        assert gw.complete("t1", user(f"q{i}")).startswith("small-b")
    calls = a.calls
    gw.complete("t1", user("q-open"))
    assert a.calls == calls, "open circuit must skip the provider"
    a.status = None
    now[0] += 31
    assert gw.complete("t1", user("q-later")).startswith("small-a"), "must recover after the cooldown"

    a.status, before = 400, b.calls
    try:
        gw.complete("t1", user("bad request"))
        raise AssertionError("400 must reach the caller")
    except ProviderError as e:
        assert e.status == 400 and b.calls == before
    a.status = b.status = 500
    try:
        gw.complete("t1", user("all down"))
        raise AssertionError("must fail")
    except ProviderError as e:
        assert e.status == 503
    assert all({"ms", "cost", "tokens", "cache_hit"} <= r.keys() for r in gw.records)
    print("gateway: all checks passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        check()
    else:
        a, b, big = (FakeProvider("small-a", (0.1, 0.4), .02), FakeProvider("small-b", (0.2, 0.6), .03),
                     FakeProvider("large-a", (3, 15), .08))
        gw = Gateway({"small": [a.entry(), b.entry()], "large": [big.entry()]}, log=lambda r: print("  ", json.dumps(r)))
        for label, text in [("simple", "Hello"), ("same again", "Hello"), ("complex", "Compare two database designs")]:
            print(label)
            gw.complete("demo", user(text))
        print("small-a goes down")
        a.status = 503
        for i in range(4):
            gw.complete("demo", user(f"Question {i}"))
