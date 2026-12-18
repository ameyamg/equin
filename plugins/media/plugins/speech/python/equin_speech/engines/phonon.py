"""Phonon 31M (Gradium, Apache 2.0) through mlx-audio's `pocket_tts`: text to
24 kHz speech, one 80 ms frame per step.

Loaded from its model folder only (the `speech-phonon-31m-en` download): the
host runs with HF_HUB_OFFLINE, and a voice is always a FILE in that folder —
mlx-audio resolves a bare voice name through `hf_hub_download`.
"""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np

CAPABILITY = "speak"
#: The voice every Phonon model folder ships with (used to warm the model).
DEFAULT_VOICE_FILE = "default-voice.safetensors"
#: A frame quieter than this (RMS, dBFS) is silence. The model's are digital
#: silence (-70 to -80 dBFS); its quietest voiced frames are above -50.
SILENCE_DBFS = -55.0
_SILENCE_RMS = 10 ** (SILENCE_DBFS / 20)


class Model:
    def __init__(self, tts: Any, model_dir: Path) -> None:
        self._tts = tts
        self._model_dir = model_dir
        self.sample_rate: int = int(tts.sample_rate)

    def voice(self, engine_voice: str) -> Path:
        """The voice's file in the model folder; refused when it is missing
        (a name mlx-audio does not find as a file is fetched from the hub)."""
        path = (self._model_dir / engine_voice).resolve()
        if path.parent != self._model_dir.resolve() or not path.is_file():
            raise ValueError(f"no voice file {engine_voice!r} in {self._model_dir}")
        return path

    def speak(self, voice: Path, text: str) -> Iterator[np.ndarray]:
        """Float32 mono frames of `text` said in `voice`, generated one per
        `next()` — the caller may drop the iterator between any two frames.
        The voice state is built fresh for every utterance: one reused across
        utterances conditions each on the previous one (stage 0: a 6-word
        line drifted from 1.3 s to 8 s)."""
        import mlx.core as mx

        state = self._tts.get_state_for_audio_prompt(str(voice))

        def frames() -> Iterator[np.ndarray]:
            for chunk in self._tts.generate_audio_stream(
                model_state=state, text_to_generate=text
            ):
                mx.eval(chunk)
                yield np.asarray(chunk, dtype=np.float32)

        return without_trailing_silence(frames())


def without_trailing_silence(frames: Iterator[np.ndarray]) -> Iterator[np.ndarray]:
    """`frames` without the silence after the last voiced one. The model
    raises its end-of-speech flag ~0.4 s late and then makes 3-5 more frames:
    0.7 s of silence after every sentence (measured 2026-12-18, all 12
    voices), which the player's own pause came on top of. A silent frame is
    held until a voiced one follows (a pause inside the sentence is kept
    whole) and dropped at the end; a voiced frame is never delayed."""
    held: list[np.ndarray] = []
    for frame in frames:
        if frame.size and float(np.sqrt(np.mean(frame * frame))) >= _SILENCE_RMS:
            yield from held
            held.clear()
            yield frame
        else:
            held.append(frame)


def load(model_dir: Path) -> Model:
    from mlx_audio.tts.utils import load as load_tts

    model = Model(load_tts(str(model_dir)), model_dir)
    # Compile the kernels now, so the first sentence starts as fast as every
    # later one.
    for _ in model.speak(model.voice(DEFAULT_VOICE_FILE), "Ready."):
        pass
    return model
