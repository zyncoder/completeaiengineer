"""Module 5 capstone: 50-question eval set and runner for the Module 3 RAG app.

    python3 capstones/evals.py                      score the hybrid version
    python3 capstones/evals.py --mode vector        score another version
    python3 capstones/evals.py --compare bm25       show which cases change
    python3 capstones/evals.py --min-pass 0.85      exit code 1 below this pass rate
"""
import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

import rag

CASES = Path(__file__).with_name("evalset.jsonl")


def load_cases():
    return [json.loads(line) for line in CASES.read_text().splitlines() if line.strip()]


def score(case, result):
    """Judge retrieval and answer separately, so you know which one to fix."""
    if case["source"] is None:
        return {"found": None, "pass": result["answer"].strip() == rag.NOT_FOUND}
    found = any(h["file"] == case["source"] and h["title"].endswith(f"> {case['section']}") for h in result["hits"])
    text = result["answer"].lower()
    correct = all(m.lower() in text for m in case["must_include"])
    return {"found": found, "pass": correct and not result["problems"]}


def run(mode, k):
    index = rag.Index(rag.load())
    rows = []
    for case in load_cases():
        result = rag.answer(index, case["question"], k, mode)
        rows.append({**case, **score(case, result), "answer": result["answer"]})
    return rows


def rate(values):
    values = list(values)
    return sum(values) / len(values) if values else 0


def report(rows, mode, k):
    by_tag = defaultdict(list)
    for r in rows:
        by_tag[r["tag"]].append(r["pass"])
    print(f"version: {mode}, k={k}, {len(rows)} cases")
    print(f"  recall@{k}   {rate(r['found'] for r in rows if r['found'] is not None):.0%}  (right section retrieved)")
    print(f"  pass rate  {rate(r['pass'] for r in rows):.0%}  (right answer, valid citations)")
    for tag, passes in by_tag.items():
        print(f"    {tag:<10} {sum(passes)}/{len(passes)}")
    for r in rows:
        if not r["pass"]:
            cause = "retrieval" if r["found"] is False else "answer"
            print(f"  FAIL {r['id']} [{cause}] {r['question']}\n       got: {r['answer']}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--mode", default="hybrid", choices=["hybrid", "bm25", "vector"])
    p.add_argument("--compare", choices=["hybrid", "bm25", "vector"])
    p.add_argument("-k", type=int, default=4)
    p.add_argument("--min-pass", type=float, default=0)
    a = p.parse_args()
    rows = run(a.mode, a.k)
    report(rows, a.mode, a.k)
    if a.compare:
        other = {r["id"]: r for r in run(a.compare, a.k)}
        print(f"\nchanges from {a.compare} to {a.mode}:")
        changed = [r for r in rows if r["pass"] != other[r["id"]]["pass"]]
        for r in changed:
            print(f"  {'fixed ' if r['pass'] else 'broken'} {r['id']} {r['question']}")
        if not changed:
            print("  none")
    if (got := rate(r["pass"] for r in rows)) < a.min_pass:
        print(f"\nBELOW THRESHOLD: {got:.0%} < {a.min_pass:.0%}")
        sys.exit(1)


if __name__ == "__main__":
    main()
