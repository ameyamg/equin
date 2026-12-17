"""The speech host: one WebSocket per session over a Unix socket, speaking
`core/protocol.ts` (SPEECH_PROTOCOL 2).

    python -m equin_speech.server --socket <path> [--idle-exit-s 600]

Serves every engine in `engines.ENGINES`: a session's `open` names the engine
and the folder its model is installed in, and the engine is loaded by the
first session naming that folder — so an engine installed after the host
started is served without a restart.

Prints `equin-speech: listening` to stderr once the socket accepts
connections; every other line on stderr is a diagnostic. Exits 0 once no
session has been open for --idle-exit-s seconds, or on SIGTERM / SIGINT,
removing its socket.
"""

import argparse
import asyncio
import json
import os
import signal
import sys
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import ModuleType
from typing import Any

# Before any engine's heavy import: a model is read from its directory, never
# fetched.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"

import numpy as np
from websockets.asyncio.server import ServerConnection, unix_serve
from websockets.exceptions import ConnectionClosed

from .engines import ENGINES, Update

PROTOCOL = 2
SAMPLE_RATE = 16_000
#: Audio gathered before a step runs: at most one partial per this much.
STEP_SAMPLES = SAMPLE_RATE * 3 // 10
READY_LINE = "equin-speech: listening"


def log(message: str) -> None:
    print(f"equin-speech: {message}", file=sys.stderr, flush=True)


class SessionError(Exception):
    """A session the client got wrong: its message is sent back as is."""


class EngineSlot:
    """One engine, loaded at most once per process and shared by every
    session. Its own single thread runs the load and every inference, so
    inference never blocks the loop and is serialized per model (MLX state is
    also per thread, so one thread is the safe owner)."""

    def __init__(self, engine_id: str, module: ModuleType, model_dir: Path) -> None:
        self.engine_id = engine_id
        self._module = module
        self.model_dir = model_dir
        self._executor = ThreadPoolExecutor(
            max_workers=1, thread_name_prefix=f"engine-{engine_id}"
        )
        self._load_lock = asyncio.Lock()
        self._model: Any = None

    @property
    def loaded(self) -> bool:
        return self._model is not None

    async def run(self, fn: Any, *args: Any) -> Any:
        return await asyncio.get_running_loop().run_in_executor(
            self._executor, fn, *args
        )

    async def model(self) -> Any:
        async with self._load_lock:
            if self._model is None:
                log(f"loading {self.engine_id} from {self.model_dir}")
                t0 = asyncio.get_running_loop().time()
                self._model = await self.run(self._module.load, self.model_dir)
                elapsed = asyncio.get_running_loop().time() - t0
                log(f"loaded {self.engine_id} in {elapsed:.1f}s")
            return self._model


# Sentinels the reader hands the processor.
SETTLE = object()
FINISH = object()
CLOSED = object()


class Host:
    def __init__(self, idle_exit_s: float) -> None:
        #: The loaded engine per id. A session naming another model folder
        #: for an id (its model was upgraded) replaces the slot; sessions
        #: still on the old one keep it alive until they end.
        self._engines: dict[str, EngineSlot] = {}
        self._idle_exit_s = idle_exit_s
        self._open = 0
        self._idle_timer: asyncio.TimerHandle | None = None
        self.stopped = asyncio.Event()

    def arm_idle(self) -> None:
        self._idle_timer = asyncio.get_running_loop().call_later(
            self._idle_exit_s, self._idle_exit
        )

    def _idle_exit(self) -> None:
        log(f"no session for {self._idle_exit_s:g}s: exiting")
        self.stopped.set()

    async def handle(self, ws: ServerConnection) -> None:
        self._open += 1
        if self._idle_timer is not None:
            self._idle_timer.cancel()
            self._idle_timer = None
        try:
            await self._session(ws)
        finally:
            self._open -= 1
            if self._open == 0:
                self.arm_idle()

    async def _session(self, ws: ServerConnection) -> None:
        try:
            slot = self._open_session(await ws.recv())
        except SessionError as err:
            log(f"session refused: {err}")
            await self._fail(ws, str(err))
            return
        except ConnectionClosed:
            return

        queue: asyncio.Queue[Any] = asyncio.Queue()
        reader = asyncio.create_task(self._read(ws, queue))
        try:
            await self._process(ws, slot, queue)
        except ConnectionClosed:
            log("session: the client went away")
        except SessionError as err:
            log(f"session: {err}")
            await self._fail(ws, str(err))
        except Exception as err:
            log("session failed:\n" + traceback.format_exc().rstrip())
            await self._fail(ws, f"{type(err).__name__}: {err}")
        finally:
            reader.cancel()

    def _open_session(self, first: str | bytes) -> EngineSlot:
        if not isinstance(first, str):
            raise SessionError("the first message must be `open`, got audio")
        try:
            msg = json.loads(first)
        except json.JSONDecodeError as err:
            raise SessionError(f"the first message is not JSON: {err}") from err
        if not isinstance(msg, dict) or msg.get("t") != "open":
            raise SessionError(f"the first message must be `open`, got {first[:200]}")
        if msg.get("protocol") != PROTOCOL:
            raise SessionError(
                f"protocol {msg.get('protocol')!r} is not this host's ({PROTOCOL})"
            )
        if msg.get("capability") != "transcribe":
            raise SessionError(f"unknown capability {msg.get('capability')!r}")
        engine_id = msg.get("engine")
        module = ENGINES.get(engine_id) if isinstance(engine_id, str) else None
        if module is None:
            raise SessionError(
                f"no engine {engine_id!r} (known: {', '.join(ENGINES)})"
            )
        model_dir = msg.get("modelDir")
        if not isinstance(model_dir, str) or not model_dir:
            raise SessionError("`open` names no `modelDir`")
        slot = self._engines.get(engine_id)
        if slot is None or slot.model_dir != Path(model_dir):
            slot = EngineSlot(engine_id, module, Path(model_dir))
            self._engines[engine_id] = slot
        return slot

    async def _read(self, ws: ServerConnection, queue: asyncio.Queue[Any]) -> None:
        """Hands every client message to the processor as soon as it lands,
        so audio sent while the engine warms or a step runs is kept."""
        try:
            async for message in ws:
                if isinstance(message, bytes):
                    if len(message) % 2:
                        queue.put_nowait(
                            SessionError(
                                "audio must be 16-bit PCM: a frame of "
                                f"{len(message)} bytes is not whole samples"
                            )
                        )
                        return
                    queue.put_nowait(message)
                    continue
                try:
                    msg = json.loads(message)
                except json.JSONDecodeError:
                    msg = None
                if isinstance(msg, dict) and msg.get("t") == "settle":
                    queue.put_nowait(SETTLE)
                    continue
                if isinstance(msg, dict) and msg.get("t") == "finish":
                    queue.put_nowait(FINISH)
                    return
                queue.put_nowait(SessionError(f"unexpected message {message[:200]}"))
                return
        except ConnectionClosed:
            pass
        queue.put_nowait(CLOSED)

    async def _process(
        self, ws: ServerConnection, slot: EngineSlot, queue: asyncio.Queue[Any]
    ) -> None:
        if not slot.loaded:
            await self._send(ws, {"t": "warming"})
        model = await slot.model()
        await self._send(ws, {"t": "ready"})
        stream = await slot.run(model.open_stream)

        pending: list[bytes] = []
        pending_bytes = 0
        partial = ""

        async def feed() -> None:
            nonlocal pending_bytes, partial
            if not pending_bytes:
                return
            audio = b"".join(pending)
            pending.clear()
            pending_bytes = 0
            pcm = np.frombuffer(audio, dtype="<i2").astype(np.float32) / 32768.0
            partial = await self._emit(ws, await slot.run(stream.feed, pcm), partial)

        while True:
            items = [await queue.get()]
            while not queue.empty():
                items.append(queue.get_nowait())
            # In order: audio sent after a `settle` is not part of it.
            for item in items:
                if item is SETTLE or item is FINISH:
                    await feed()
                    last = stream.finish if item is FINISH else stream.settle
                    partial = await self._emit(ws, await slot.run(last), partial)
                    if item is FINISH:
                        await self._send(ws, {"t": "done"})
                        return
                    await self._send(ws, {"t": "settled"})
                elif item is CLOSED:
                    log("session: closed before `finish`")
                    return
                elif isinstance(item, SessionError):
                    raise item
                else:
                    pending.append(item)
                    pending_bytes += len(item)
            if pending_bytes >= STEP_SAMPLES * 2:
                await feed()

    async def _emit(self, ws: ServerConnection, update: Update, partial: str) -> str:
        if update.final:
            await self._send(ws, {"t": "final", "text": update.final})
        if update.partial != partial:
            await self._send(ws, {"t": "partial", "text": update.partial})
        return update.partial

    async def _send(self, ws: ServerConnection, msg: dict[str, Any]) -> None:
        await ws.send(json.dumps(msg))

    async def _fail(self, ws: ServerConnection, message: str) -> None:
        try:
            await self._send(ws, {"t": "error", "kind": "failed", "message": message})
            await ws.close()
        except ConnectionClosed:
            pass


async def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="equin_speech.server")
    parser.add_argument("--socket", required=True, type=Path)
    parser.add_argument("--idle-exit-s", type=float, default=600.0)
    args = parser.parse_args(argv)
    host = Host(args.idle_exit_s)
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, host.stopped.set)

    socket_path: Path = args.socket
    # A socket file left by a host that died is stale: nothing listens on it.
    socket_path.unlink(missing_ok=True)
    async with unix_serve(
        host.handle, str(socket_path), compression=None, max_size=1 << 20
    ):
        try:
            host.arm_idle()
            print(READY_LINE, file=sys.stderr, flush=True)
            await host.stopped.wait()
        finally:
            socket_path.unlink(missing_ok=True)


if __name__ == "__main__":
    asyncio.run(main())
