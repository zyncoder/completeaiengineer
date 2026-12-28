"""Module 4 capstone: an agent that books meetings with a calendar tool.

    python3 capstones/agent.py          demo: finds a free slot, asks you, books it
    python3 capstones/agent.py check    run the checks
"""
import hashlib
import json
import sys
from datetime import datetime, timedelta

import llm

TOOLS = [
    {"name": "find_free_slots",
     "description": "Free start times for a meeting where every attendee is available, 09:00 to 18:00.",
     "parameters": {"type": "object", "required": ["attendees", "date", "minutes"], "properties": {
         "attendees": {"type": "array", "items": {"type": "string"}},
         "date": {"type": "string", "description": "YYYY-MM-DD"},
         "minutes": {"type": "integer"},
         "after": {"type": "string", "description": "Earliest start, HH:MM"}}}},
    {"name": "book_meeting",
     "description": "Book a meeting. Only use a start time returned by find_free_slots. A person must approve it.",
     "parameters": {"type": "object", "required": ["title", "attendees", "start", "minutes"], "properties": {
         "title": {"type": "string"}, "attendees": {"type": "array", "items": {"type": "string"}},
         "start": {"type": "string", "description": "YYYY-MM-DDTHH:MM"}, "minutes": {"type": "integer"}}}},
]


class ToolError(Exception):
    """A message the model can act on."""


class Calendar:
    def __init__(self, people, events=()):
        self.people, self.events, self.by_key = set(people), list(events), {}

    def _known(self, attendees):
        if unknown := set(attendees) - self.people:
            raise ToolError(f"Unknown: {sorted(unknown)}. Known people: {sorted(self.people)}.")

    def _clash(self, attendees, start, end):
        return next((e for e in self.events if set(e["attendees"]) & set(attendees)
                     and start < e["start"] + timedelta(minutes=e["minutes"]) and e["start"] < end), None)

    def find_free_slots(self, attendees, date, minutes, after="09:00"):
        self._known(attendees)
        try:
            t = max(datetime.fromisoformat(f"{date}T09:00"), datetime.fromisoformat(f"{date}T{after}"))
            close = datetime.fromisoformat(f"{date}T18:00")
        except ValueError:
            raise ToolError(f"Use date YYYY-MM-DD and after HH:MM. Got {date!r} and {after!r}.")
        slots, length = [], timedelta(minutes=minutes)
        while t + length <= close and len(slots) < 3:
            if not self._clash(attendees, t, t + length):
                slots.append(t.isoformat(timespec="minutes"))
            t += timedelta(minutes=30)
        return slots or "No free slot that day. Try another date."

    def book_meeting(self, title, attendees, start, minutes, key=None):
        if key in self.by_key:
            return self.by_key[key]  # a repeat gets the first result, not a second event
        self._known(attendees)
        try:
            begin = datetime.fromisoformat(start)
        except ValueError:
            raise ToolError(f"Use start YYYY-MM-DDTHH:MM. Got {start!r}.")
        if e := self._clash(attendees, begin, begin + timedelta(minutes=minutes)):
            raise ToolError(f"Clash with '{e['title']}' at {e['start']:%H:%M}. Call find_free_slots for alternatives.")
        self.events.append({"title": title, "attendees": attendees, "start": begin, "minutes": minutes})
        result = {"status": "booked", "title": title, "start": start}
        if key:
            self.by_key[key] = result
        return result


def run_agent(task, calendar, model, approve, max_steps=8, run_id="run", log=lambda *_: None):
    """model(messages) returns {"content", "tool_calls"}. approve(name, args) returns True or a reason."""
    messages = [{"role": "system", "content": "You book meetings. Check availability first. Never guess attendees or dates."},
                {"role": "user", "content": task}]
    seen = []
    for _ in range(max_steps):
        reply = model(messages)
        messages.append({"role": "assistant", **reply})
        calls = reply.get("tool_calls") or []
        if not calls:
            return {"status": "done", "answer": reply["content"], "messages": messages}
        for call in calls:
            name, raw = call["function"]["name"], call["function"]["arguments"]
            seen.append((name, raw))
            if seen[-3:] == [(name, raw)] * 3:
                return {"status": "stopped", "answer": f"Stopped: {name} was repeated three times.", "messages": messages}
            result = execute(calendar, name, raw, approve, run_id)
            log(name, raw, result)
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result)})
    return {"status": "stopped", "answer": "Stopped: step limit reached.", "messages": messages}


def execute(calendar, name, raw, approve, run_id):
    try:
        args = json.loads(raw)
        if name == "find_free_slots":
            return calendar.find_free_slots(**args)
        if name == "book_meeting":
            verdict = approve(name, args)  # enforced here, whatever the model says
            if verdict is not True:
                return {"error": f"Not approved: {verdict or 'no reason given'}"}
            key = hashlib.sha256(f"{run_id}:{name}:{json.dumps(args, sort_keys=True)}".encode()).hexdigest()
            return calendar.book_meeting(**args, key=key)
        return {"error": f"No tool {name!r}. Available: {[t['name'] for t in TOOLS]}"}
    except ToolError as e:
        return {"error": str(e)}
    except (ValueError, TypeError) as e:
        return {"error": f"Bad arguments: {e}"}


def tool_call(name, args, id="c1"):
    return {"content": None, "tool_calls": [{"id": id, "type": "function",
            "function": {"name": name, "arguments": json.dumps(args)}}]}


def scripted_model(attendees, date, minutes, after):
    """Offline stand-in that follows the same steps a real model would."""
    def model(messages):
        last = messages[-1]
        if last["role"] == "user":
            return tool_call("find_free_slots", {"attendees": attendees, "date": date, "minutes": minutes, "after": after})
        result = json.loads(last["content"])
        if isinstance(result, list):
            return tool_call("book_meeting", {"title": "Project review", "attendees": attendees, "start": result[0], "minutes": minutes}, "c2")
        if isinstance(result, dict) and result.get("status") == "booked":
            return {"content": f"Booked: {result['title']} at {result['start']}."}
        return {"content": f"I could not book it. {result}"}
    return model


def sample_calendar():
    return Calendar(["me", "asha", "ravi"], [
        {"title": "Design sync", "attendees": ["asha"], "start": datetime(2026, 3, 5, 14, 0), "minutes": 60}])


def check():
    model = scripted_model(["me", "asha"], "2026-03-05", 30, "14:00")
    cal = sample_calendar()
    r = run_agent("30 minutes with Asha", cal, model, lambda *_: True)
    assert r["status"] == "done" and cal.events[-1]["start"] == datetime(2026, 3, 5, 15, 0), "must avoid the clash"

    cal = sample_calendar()
    r = run_agent("same", cal, model, lambda *_: "too late in the day")
    assert len(cal.events) == 1 and "too late" in r["answer"], "nothing is booked without approval"

    args = {"title": "x", "attendees": ["me"], "start": "2026-03-05T10:00", "minutes": 30}
    first = cal.book_meeting(**args, key="k")
    assert cal.book_meeting(**args, key="k") == first and len(cal.events) == 2

    stuck = lambda m: tool_call("find_free_slots", {"attendees": ["nobody"], "date": "2026-03-05", "minutes": 30})
    assert "repeated" in run_agent("loop", cal, stuck, lambda *_: True)["answer"]
    n = iter(range(100))
    busy = lambda m: tool_call("find_free_slots", {"attendees": ["me"], "date": "2026-03-05", "minutes": next(n) + 1})
    assert "step limit" in run_agent("long", cal, busy, lambda *_: True)["answer"]
    assert "YYYY-MM-DD" in execute(cal, "find_free_slots", '{"attendees":["me"],"date":"5 March","minutes":30}', None, "r")["error"]
    print("agent: all checks passed")


def ask_person(name, args):
    print(f"\nApprove {name}?\n{json.dumps(args, indent=2)}")
    reply = input("y to approve, or type a reason to refuse> ").strip()
    return True if reply.lower() == "y" else reply


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        check()
    else:
        task = "Book 30 minutes with asha and me on 2026-03-05, from 14:00. Title: Project review."
        model = (lambda m: llm.chat(m, TOOLS)) if llm.ONLINE else scripted_model(["me", "asha"], "2026-03-05", 30, "14:00")
        print("task:", task)
        result = run_agent(task, sample_calendar(), model, ask_person,
                           log=lambda n, a, r: print(f"  {n}({a})\n    -> {json.dumps(r)}"))
        print("\n" + result["answer"])
