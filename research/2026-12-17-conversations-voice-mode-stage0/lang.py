import sys, wave, os
os.environ["HF_HUB_OFFLINE"] = "1"
from pathlib import Path
import numpy as np
sys.path.insert(0, sys.argv[1])
from equin_speech.engines import parakeet
m = parakeet.load(Path(sys.argv[2]))
w = wave.open(sys.argv[3]); a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
s = m.open_stream(); out = []
for i in range(0, len(a), 4800):
    u = s.feed(a[i:i+4800]); out.append(u.final)
out.append(s.finish().final)
print("".join(out))
