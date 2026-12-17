"""The engines the host can run, by id — the same closed list as
`core/engines.ts`. Every engine module is imported here, at startup: its
imports are cheap (heavy ones live inside its `load`), and a checkout deleted
after the host started can then never break a later lazy import.

An engine module exposes `load(model_dir: Path) -> Model`, run once per
process on the engine's own worker thread; `Model.open_stream() -> Stream`;
and `Stream.feed(pcm) -> Update`, `Stream.settle() -> Update` and
`Stream.finish() -> Update`, where `pcm` is float32 mono at 16 kHz. `settle`
makes everything heard so far final (its `partial` is empty) and leaves the
stream open: audio fed after it continues what was heard. `finish` ends the
stream the same way, and is its last call. Every call on a model or its streams happens on that
one thread, so a model needs no lock of its own.
"""

from dataclasses import dataclass
from types import ModuleType

from . import parakeet


@dataclass(frozen=True)
class Update:
    """What one step of a stream settled and what it still guesses."""

    #: Text settled by this step, never revised (may be empty).
    final: str
    #: The whole unsettled tail after every final so far (may be empty).
    partial: str


ENGINES: dict[str, ModuleType] = {
    "parakeet": parakeet,
}
