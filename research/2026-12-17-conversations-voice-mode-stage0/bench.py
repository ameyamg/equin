"""Stage 0 spike: Phonon via mlx-audio from a local folder, network off;
first-audio / RTF alone and with Parakeet streaming 300 ms steps on its own
thread in the same process (as the speech host runs each engine)."""

import json
import os
import socket
import sys
import threading
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"

# Hard network block: any inet connect raises, so an offline claim is proven.
_orig_connect = socket.socket.connect


def _no_net(self, addr):
    if self.family in (socket.AF_INET, socket.AF_INET6):
        raise RuntimeError(f"NETWORK ATTEMPT to {addr}")
    return _orig_connect(self, addr)


socket.socket.connect = _no_net
_orig_cc = socket.create_connection
socket.create_connection = lambda *a, **k: (_ for _ in ()).throw(
    RuntimeError(f"NETWORK ATTEMPT create_connection {a[:1]}")
)

import numpy as np

PHONON_DIR = Path(sys.argv[1])
PARAKEET_DIR = Path(sys.argv[2])
OUT = Path(sys.argv[3])
MODE = sys.argv[4]  # alone | contended | punct
RUNS = int(sys.argv[5]) if len(sys.argv) > 5 else 5
OUT.mkdir(parents=True, exist_ok=True)

SENTENCES = [
    "Sure, I'm looking at that now.",
    "The build failed on the type check, in the speech plugin.",
    "I found the cause: the relay closes the socket before the host is ready, so the page reconnects and loses the session.",
]

PUNCT = {
    "p1-full-stops": "I checked the build. It passed. Then I pushed it.",
    "p1-commas": "I checked the build, it passed, then I pushed it.",
    "p1-no-punct": "I checked the build it passed then I pushed it",
    "p2-ellipsis": "Well... I think it works. But... I'm not sure.",
    "p2-no-ellipsis": "Well I think it works. But I'm not sure.",
    "p3-question": "Do you want me to push it now?",
    "p4-dash": "There is one problem - the socket reconnects when it should fail.",
}

before = set(sys.modules)
t0 = time.perf_counter()
import mlx.core as mx
from mlx_audio.tts.utils import load

t_import = time.perf_counter() - t0
tts_pool = ThreadPoolExecutor(1, thread_name_prefix="engine-phonon")
t0 = time.perf_counter()
tts = tts_pool.submit(load, str(PHONON_DIR)).result()
t_load = time.perf_counter() - t0
heavy = sorted(
    m for m in set(sys.modules) - before
    if m.split(".")[0] in ("transformers", "scipy", "sentencepiece", "tokenizers", "huggingface_hub", "requests", "sounddevice", "miniaudio")
    and "." not in m
)
voice = str(PHONON_DIR / "default-voice.safetensors")
state = tts_pool.submit(tts.get_state_for_audio_prompt, voice).result()
sr = tts.sample_rate
print(json.dumps({"import_s": round(t_import, 2), "load_s": round(t_load, 2), "sample_rate": sr, "heavy_top_modules_imported": heavy}), flush=True)

def speak(text):
    """Time to first chunk and total, pulling one chunk per step."""
    t0 = time.perf_counter()
    first = None
    chunks = []
    st = tts.get_state_for_audio_prompt(voice)  # fresh per utterance, as generate() does
    for chunk in tts.generate_audio_stream(model_state=st, text_to_generate=text):
        mx.eval(chunk)
        if first is None:
            first = time.perf_counter() - t0
        chunks.append(np.array(chunk))
    total = time.perf_counter() - t0
    audio = np.concatenate(chunks) if chunks else np.zeros(0, np.float32)
    return first, total, audio


def write_wav(path, audio):
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


# Warm (kernel compile).
tts_pool.submit(speak, "Warming up.").result()

if MODE == "punct":
    for name, text in PUNCT.items():
        f, tot, audio = tts_pool.submit(speak, text).result()
        p = OUT / f"{name}.wav"
        write_wav(p, audio)
        # Pauses: runs of near-silence >= 150 ms.
        env = np.abs(audio)
        win = int(sr * 0.02)
        frames = env[: len(env) // win * win].reshape(-1, win).max(axis=1)
        silent = frames < 0.01
        gaps, run = [], 0
        for s in silent:
            if s:
                run += 1
            else:
                if run * 20 >= 150 and len(gaps) >= 0:
                    gaps.append(run * 20)
                run = 0
        print(json.dumps({"file": str(p), "text": text, "dur_s": round(len(audio) / sr, 2), "inner_pauses_ms": gaps[1:] if gaps and silent[0] else gaps}), flush=True)
    sys.exit(0)

stop = threading.Event()
asr_stats = {"steps": 0, "step_s": []}
if MODE in ("contended", "asr_only"):
    sys.path.insert(0, sys.argv[6])
    from equin_speech.engines import parakeet

    asr_pool = ThreadPoolExecutor(1, thread_name_prefix="engine-parakeet")
    pk = asr_pool.submit(parakeet.load, PARAKEET_DIR).result()
    with wave.open(sys.argv[7]) as w:
        speech = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768

    def asr_loop():
        step = 16000 * 3 // 10
        while not stop.is_set():
            stream = pk.open_stream()
            for i in range(0, len(speech), step):
                if stop.is_set():
                    break
                t = time.perf_counter()
                asr_pool.submit(stream.feed, speech[i : i + step]).result()
                d = time.perf_counter() - t
                asr_stats["steps"] += 1
                asr_stats["step_s"].append(d)
                time.sleep(max(0, 0.3 - d))  # real-time pace
            asr_pool.submit(stream.finish).result()

    th = threading.Thread(target=asr_loop, daemon=True)
    th.start()
    time.sleep(2)

tts_pool.submit(mx.reset_peak_memory).result()
if MODE == "asr_only":
    time.sleep(RUNS)
    RUNS = 0
for run in range(RUNS):
    for i, text in enumerate(SENTENCES):
        la = os.getloadavg()[0]
        f, tot, audio = tts_pool.submit(speak, text).result()
        dur = len(audio) / sr
        print(json.dumps({"mode": MODE, "run": run, "sentence": i, "load1": round(la, 1), "first_audio_s": round(f, 3), "total_s": round(tot, 2), "audio_s": round(dur, 2), "rtf": round(tot / dur, 3)}), flush=True)
        if MODE == "alone":
            write_wav(OUT / f"sentence-{i}-run{run}.wav", audio)
stop.set()
s = sorted(asr_stats["step_s"])
print(json.dumps({"peak_mem_gb": round(mx.get_peak_memory() / 1e9, 2), "asr_steps": asr_stats["steps"], "asr_step_p50_s": round(s[len(s) // 2], 3) if s else None, "asr_step_p95_s": round(s[int(len(s) * 0.95)], 3) if s else None}), flush=True)
