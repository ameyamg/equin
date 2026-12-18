import sys, json, time, numpy as np
from pathlib import Path
from equin_speech.engines import smart_turn
W = np.load(sys.argv[1]); t = time.time(); m = smart_turn.load(Path(sys.argv[2])); load = time.time() - t
out = {}; ts = []
for n in W.files:
    t = time.perf_counter(); out[n] = m.complete(W[n]); ts.append(time.perf_counter() - t)
print(json.dumps({"probs": out, "load_s": load, "ms": sorted(round(x*1000, 1) for x in ts)}))
