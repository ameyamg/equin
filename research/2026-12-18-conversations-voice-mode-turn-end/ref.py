import sys, numpy as np, onnxruntime as ort, json
sys.path.insert(0, sys.argv[2])
from _whisper_features import compute_whisper_log_mel_features
W = np.load(sys.argv[1]); out = {}
for model in ("cpu", "gpu"):
    so = ort.SessionOptions(); so.inter_op_num_threads = 1
    s = ort.InferenceSession(f"{sys.argv[2]}/smart-turn-v3.2-{model}.onnx", sess_options=so)
    for n in W.files:
        a = W[n]; a = a[-128000:] if len(a) >= 128000 else np.pad(a, (128000-len(a), 0))
        f = compute_whisper_log_mel_features(a)[None]
        out.setdefault(n, {})[model] = float(s.run(None, {"input_features": f})[0].reshape(-1)[0])
print(json.dumps(out))
