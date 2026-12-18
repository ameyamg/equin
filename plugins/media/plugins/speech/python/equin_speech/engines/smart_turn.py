"""Smart Turn v3.2 (Daily / Pipecat, BSD-2-Clause): has the speaker finished
their turn, judged from the AUDIO of it — intonation, rhythm, a word left
hanging — not from its words. A Whisper-Tiny encoder, attention pooling and a
small classifier (`SmartTurnV3Model` in github.com/pipecat-ai/smart-turn
`train.py`), 8 M parameters, 23 languages (French included).

Upstream ships ONNX only, and onnxruntime has no wheel for the host's Python
(3.15): the network is re-built here on MLX and its weights read straight out
of the pinned fp32 ONNX file (`onnx_weights`, a small protobuf reader — no
`onnx` package). Checked against onnxruntime by
`research/2026-12-18-conversations-voice-mode-turn-end/` (`ref.py`, `port.py`).

Not a session engine of its own: a transcribe session that names it judges
the audio it already holds (`judge`, `core/protocol.ts`).
"""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np

CAPABILITY = "turn"
#: The pinned model file in the model folder (`speech-smart-turn-v3` dep).
MODEL_FILE = "smart-turn-v3.2-gpu.onnx"
SAMPLE_RATE = 16_000
#: The model sees at most the last 8 s of the turn; a shorter turn is padded
#: with silence BEFORE it (as upstream's inference does).
WINDOW_SAMPLES = 8 * SAMPLE_RATE

_N_FFT = 400
_HOP = 160
_N_MELS = 80
_HEADS = 6
_LAYERS = 4


# ── Whisper log-mel features (the math of transformers'
#    WhisperFeatureExtractor, Apache-2.0, as Pipecat vendors it) ─────────────


def _hz_to_mel(f: np.ndarray) -> np.ndarray:
    f = np.atleast_1d(np.asarray(f, dtype=np.float64))
    mels = 3.0 * f / 200.0
    log = f >= 1000.0
    mels[log] = 15.0 + np.log(f[log] / 1000.0) * (27.0 / np.log(6.4))
    return mels


def _mel_to_hz(m: np.ndarray) -> np.ndarray:
    m = np.atleast_1d(np.asarray(m, dtype=np.float64))
    f = 200.0 * m / 3.0
    log = m >= 15.0
    f[log] = 1000.0 * np.exp((np.log(6.4) / 27.0) * (m[log] - 15.0))
    return f


def _mel_filters() -> np.ndarray:
    """Slaney mel filterbank, (n_fft/2+1, 80)."""
    bins = _N_FFT // 2 + 1
    edges = _mel_to_hz(
        np.linspace(_hz_to_mel(np.array([0.0]))[0], _hz_to_mel(np.array([8000.0]))[0], _N_MELS + 2)
    )
    fft = np.linspace(0, SAMPLE_RATE // 2, bins)
    slopes = edges[None, :] - fft[:, None]
    down = -slopes[:, :-2] / np.diff(edges)[:-1]
    up = slopes[:, 2:] / np.diff(edges)[1:]
    filters = np.maximum(0.0, np.minimum(down, up))
    return filters * (2.0 / (edges[2 : _N_MELS + 2] - edges[:_N_MELS]))[None, :]


_FILTERS = _mel_filters()
_WINDOW = np.hanning(_N_FFT + 1)[:-1]


def window(audio: np.ndarray) -> np.ndarray:
    """The last 8 s of `audio` (float32 at 16 kHz), silence-padded in front."""
    audio = np.asarray(audio, dtype=np.float32)
    if audio.size >= WINDOW_SAMPLES:
        return audio[-WINDOW_SAMPLES:]
    return np.pad(audio, (WINDOW_SAMPLES - audio.size, 0))


def features(audio: np.ndarray) -> np.ndarray:
    """(80, 800) log-mel features of an 8 s window."""
    x = window(audio)
    x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
    padded = np.pad(x.astype(np.float64), (_N_FFT // 2, _N_FFT // 2), mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(padded, _N_FFT)[::_HOP]
    power = np.abs(np.fft.rfft(frames * _WINDOW, axis=-1)) ** 2
    log = np.log10(np.maximum(1e-10, _FILTERS.T @ power.T))[:, :-1]
    log = np.maximum(log, log.max() - 8.0)
    return ((log + 4.0) / 4.0).astype(np.float32)


# ── The ONNX file's weights (protobuf, read by hand) ────────────────────────


def _varint(buf: bytes, at: int) -> tuple[int, int]:
    value = shift = 0
    while True:
        b = buf[at]
        at += 1
        value |= (b & 0x7F) << shift
        if b < 0x80:
            return value, at
        shift += 7


def _fields(buf: bytes) -> Iterator[tuple[int, int, Any]]:
    """(field number, wire type, value) of one protobuf message."""
    at = 0
    while at < len(buf):
        key, at = _varint(buf, at)
        field, wire = key >> 3, key & 7
        if wire == 0:
            value, at = _varint(buf, at)
        elif wire == 1:
            value, at = buf[at : at + 8], at + 8
        elif wire == 2:
            size, at = _varint(buf, at)
            value, at = buf[at : at + size], at + size
        elif wire == 5:
            value, at = buf[at : at + 4], at + 4
        else:
            raise ValueError(f"onnx: unsupported protobuf wire type {wire}")
        yield field, wire, value


_FLOAT = 1  # TensorProto.DataType.FLOAT


def onnx_weights(path: Path) -> tuple[dict[str, np.ndarray], list[tuple[str, list[str]]]]:
    """The graph's float initializers by name, and its nodes in order
    (op type, inputs). Only what this model's file uses: float32 tensors
    stored as `raw_data`."""
    data = path.read_bytes()
    graph = next(v for f, w, v in _fields(data) if f == 7 and w == 2)
    weights: dict[str, np.ndarray] = {}
    nodes: list[tuple[str, list[str]]] = []
    for field, wire, value in _fields(graph):
        if field == 1 and wire == 2:  # NodeProto
            inputs: list[str] = []
            op = ""
            for f, _, v in _fields(value):
                if f == 1:
                    inputs.append(v.decode())
                elif f == 4:
                    op = v.decode()
            nodes.append((op, inputs))
        elif field == 5 and wire == 2:  # TensorProto
            dims: list[int] = []
            dtype = name = None
            raw = b""
            for f, w, v in _fields(value):
                if f == 1 and w == 0:
                    dims.append(v)
                elif f == 1 and w == 2:  # packed dims
                    at = 0
                    while at < len(v):
                        d, at = _varint(v, at)
                        dims.append(d)
                elif f == 2:
                    dtype = v
                elif f == 8:
                    name = v.decode()
                elif f == 9:
                    raw = v
            if dtype == _FLOAT and name is not None:
                weights[name] = np.frombuffer(raw, dtype="<f4").reshape(dims).copy()
    return weights, nodes


def _named_weights(path: Path) -> dict[str, np.ndarray]:
    """The model's weights under the PyTorch module's names. The exporter
    names a bias by its module but a projection matrix `val_<n>` (already
    transposed to [in, out]): those are named here by their MatMul's place in
    the graph — per layer q, k, v, out, fc1, fc2, then the pooling's two."""
    weights, nodes = onnx_weights(path)
    matmuls = [ins[1] for op, ins in nodes if op == "MatMul" and ins[1] in weights]
    roles = [
        f"encoder.layers.{i}.{p}"
        for i in range(_LAYERS)
        for p in ("q", "k", "v", "out", "fc1", "fc2")
    ] + ["pool.0", "pool.2"]
    if len(matmuls) != len(roles):
        raise ValueError(
            f"smart-turn: {len(matmuls)} weight matrices in {path.name}, expected {len(roles)}"
        )
    named = {k.removeprefix("inner."): v for k, v in weights.items() if k.startswith("inner.")}
    for role, name in zip(roles, matmuls, strict=True):
        named[f"{role}.matrix"] = weights[name]
    return named


# ── The network, on MLX ─────────────────────────────────────────────────────


class Model:
    def __init__(self, w: dict[str, np.ndarray]) -> None:
        import mlx.core as mx

        self._w = {k: mx.array(v) for k, v in w.items()}
        # MLX convolutions are channels-last: weights (out, kernel, in).
        for conv in ("encoder.conv1.weight", "encoder.conv2.weight"):
            self._w[conv] = mx.array(np.transpose(w[conv], (0, 2, 1)))

    def complete(self, audio: np.ndarray) -> float:
        """The probability (0–1) that the turn in `audio` (float32, 16 kHz,
        ending now) is finished. Upstream's threshold is 0.5."""
        import mlx.core as mx

        w = self._w
        gelu = lambda x: x * 0.5 * (1.0 + mx.erf(x / np.sqrt(2.0)))  # noqa: E731

        def ln(x: Any, name: str) -> Any:
            return mx.fast.layer_norm(x, w[f"{name}.weight"], w[f"{name}.bias"], 1e-5)

        x = mx.array(features(audio).T[None])  # (1, 800, 80)
        x = gelu(mx.conv1d(x, w["encoder.conv1.weight"], padding=1) + w["encoder.conv1.bias"])
        x = gelu(
            mx.conv1d(x, w["encoder.conv2.weight"], stride=2, padding=1)
            + w["encoder.conv2.bias"]
        )
        x = x + w["encoder.embed_positions.weight"]  # (1, 400, 384)
        n, d = x.shape[1], x.shape[2]
        head = d // _HEADS
        for i in range(_LAYERS):
            p = f"encoder.layers.{i}"
            h = ln(x, f"{p}.self_attn_layer_norm")
            q = h @ w[f"{p}.q.matrix"] + w[f"{p}.self_attn.q_proj.bias"]
            k = h @ w[f"{p}.k.matrix"]
            v = h @ w[f"{p}.v.matrix"] + w[f"{p}.self_attn.v_proj.bias"]
            q, k, v = (t.reshape(1, n, _HEADS, head).transpose(0, 2, 1, 3) for t in (q, k, v))
            a = mx.fast.scaled_dot_product_attention(q, k, v, scale=head**-0.5)
            a = a.transpose(0, 2, 1, 3).reshape(1, n, d)
            x = x + a @ w[f"{p}.out.matrix"] + w[f"{p}.self_attn.out_proj.bias"]
            h = ln(x, f"{p}.final_layer_norm")
            h = gelu(h @ w[f"{p}.fc1.matrix"] + w[f"{p}.fc1.bias"])
            x = x + h @ w[f"{p}.fc2.matrix"] + w[f"{p}.fc2.bias"]
        x = ln(x, "encoder.layer_norm")
        score = mx.tanh(x @ w["pool.0.matrix"] + w["pool_attention.0.bias"])
        score = score @ w["pool.2.matrix"] + w["pool_attention.2.bias"]
        pooled = (x * mx.softmax(score, axis=1)).sum(axis=1)  # (1, 384)
        c = pooled @ w["classifier.0.weight"].T + w["classifier.0.bias"]
        c = gelu(ln(c, "classifier.1"))
        c = gelu(c @ w["classifier.4.weight"].T + w["classifier.4.bias"])
        c = c @ w["classifier.6.weight"].T + w["classifier.6.bias"]
        out = mx.sigmoid(c)
        mx.eval(out)
        return float(np.asarray(out).reshape(-1)[0])


def load(model_dir: Path) -> Model:
    model = Model(_named_weights(model_dir / MODEL_FILE))
    # Compile the kernels now, so the first judgement is as fast as the next.
    model.complete(np.zeros(SAMPLE_RATE, dtype=np.float32))
    return model
