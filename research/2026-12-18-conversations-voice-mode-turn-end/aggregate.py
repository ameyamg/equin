"""Aggregates `TURN-END {...}` lines of turn-end-wav.ts runs.
Usage: python3 aggregate.py <label> <log>..."""
import json, sys, statistics as st
label, logs = sys.argv[1], sys.argv[2:]
rows = [json.loads(l[len("TURN-END "):]) for p in logs for l in open(p) if l.startswith("TURN-END ")]
def pct(xs, q):
    xs = sorted(xs); return xs[min(len(xs)-1, int(round(q*(len(xs)-1))))] if xs else None
print(f"== {label}: {len(rows)} clips")
for kind in ("hes", "fin"):
    for lang in ("en", "fr", None):
        rs = [r for r in rows if r["kind"] == kind and (lang is None or r["lang"] == lang)]
        if not rs: continue
        lost = [r for r in rs if r["turns"] == 0]
        heard = [r for r in rs if r["turns"] > 0]
        cut = [r for r in heard if r["cut"]]
        lat = [r["endToSentMs"] for r in heard if not r["cut"] and r["endToSentMs"] is not None]
        gate = [r["gateMs"] for r in heard if not r["cut"] and r["gateMs"] is not None]
        print(f"{kind} {lang or 'all'}: n={len(rs)} lost={len(lost)} cut={len(cut)}/{len(heard)}"
              + (f" end→sent median={st.median(lat):.0f} p90={pct(lat,.9)} max={max(lat)} ms; gate median={st.median(gate):.0f}" if lat else ""))
for r in rows:
    flag = "LOST" if r["turns"] == 0 else ("CUT " if r["cut"] else "ok  ")
    print(f"  {flag} {r['kind']} {r['lang']} {r['voice']:9} pause={r['pauseMs']:>4} end→sent={r['endToSentMs']}  {r['text'][:45]!r} -> {r['sent']}")
