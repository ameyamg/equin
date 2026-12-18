"""Cuts turn windows from the corpus: each clip from 0.5 s before it starts
to 0.2 s into its hesitation (hes) and to 0.2 s after its end (all)."""
import json, sys, wave
from pathlib import Path
import numpy as np
C = Path(sys.argv[1]); SR = 16000
m = json.loads((C / "manifest.json").read_text())
wavs = {}
def wav(g):
    if g not in wavs:
        with wave.open(str(C / f"turns-{g}.wav")) as w:
            wavs[g] = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.float32) / 32768
    return wavs[g]
names, arrays = [], []
for i, c in enumerate(m):
    x = wav(c["wav"]); a = int((c["start_s"] - 0.5) * SR); e = int(c["end_s"] * SR)
    seg = x[int(c["start_s"]*SR): e]
    if c["kind"] == "hes":
        n = 320; fr = seg[: len(seg)//n*n].reshape(-1, n)
        q = np.sqrt((fr**2).mean(1)) < 10**(-45/20)
        best = (0, 0); run = 0
        for k, v in enumerate(q):
            run = run + 1 if v else 0
            if run > best[1]: best = (k - run + 1, run)
        p = int(c["start_s"]*SR) + best[0]*n
        names.append(f"{i}:hes-mid"); arrays.append(x[a: p + int(0.2*SR)])
    names.append(f"{i}:{c['kind']}-end"); arrays.append(x[a: e + int(0.2*SR)])
np.savez(C / "windows.npz", **{n: a for n, a in zip(names, arrays)})
print(len(names), "windows")
