"""End-to-end check of a running host: streams a WAV file through one session
and fails unless the finals make a non-empty transcript.

    python -m equin_speech.selftest --socket <path> --wav <16 kHz mono s16 .wav>
        [--engine parakeet] [--speed 1.0]

--speed paces the audio: 1.0 is real time, 0 sends it all at once.
"""

import argparse
import asyncio
import json
import sys
import time
import wave
from pathlib import Path

from websockets.asyncio.client import unix_connect

FRAME_MS = 100


def read_pcm(path: Path) -> bytes:
    with wave.open(str(path), "rb") as w:
        shape = (w.getframerate(), w.getnchannels(), w.getsampwidth())
        if shape != (16_000, 1, 2):
            raise SystemExit(f"selftest: {path} is {shape}, want (16000, 1, 2)")
        return w.readframes(w.getnframes())


async def run(socket: Path, pcm: bytes, engine: str, speed: float) -> str:
    finals: list[str] = []
    t0 = time.monotonic()

    def at() -> str:
        return f"{time.monotonic() - t0:6.2f}s"

    async with unix_connect(str(socket), "ws://localhost/", compression=None) as ws:
        await ws.send(
            json.dumps(
                {"t": "open", "protocol": 1, "capability": "transcribe", "engine": engine}
            )
        )
        frame = 16_000 * 2 * FRAME_MS // 1000
        sent_until: list[float] = [0.0]

        async def send() -> None:
            for i in range(0, len(pcm), frame):
                await ws.send(pcm[i : i + frame])
                sent_until[0] = (i + frame) / 32_000
                if speed:
                    await asyncio.sleep(FRAME_MS / 1000 / speed)
            print(f"[{at()}] finish", flush=True)
            await ws.send(json.dumps({"t": "finish"}))

        sender = asyncio.create_task(send())
        async for raw in ws:
            msg = json.loads(raw)
            audio = f"audio sent {sent_until[0]:5.2f}s"
            match msg["t"]:
                case "final":
                    finals.append(msg["text"])
                    print(f"[{at()}] ({audio}) final   {msg['text']!r}", flush=True)
                case "partial":
                    print(f"[{at()}] ({audio}) partial {msg['text']!r}", flush=True)
                case "error":
                    raise SystemExit(f"selftest: host error: {msg}")
                case "done":
                    print(f"[{at()}] done", flush=True)
                    break
                case _:
                    print(f"[{at()}] {msg['t']}", flush=True)
        await sender
    return "".join(finals)


def main() -> None:
    parser = argparse.ArgumentParser(prog="equin_speech.selftest")
    parser.add_argument("--socket", required=True, type=Path)
    parser.add_argument("--wav", required=True, type=Path)
    parser.add_argument("--engine", default="parakeet")
    parser.add_argument("--speed", type=float, default=1.0)
    args = parser.parse_args()
    transcript = asyncio.run(
        run(args.socket, read_pcm(args.wav), args.engine, args.speed)
    )
    print(f"transcript: {transcript!r}", flush=True)
    if not transcript.strip():
        print("selftest: FAILED — the finals are empty", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
