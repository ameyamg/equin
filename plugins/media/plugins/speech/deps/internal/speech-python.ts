import { defineDep } from "@plugins/infra/plugins/deps/deps";
import { pythonEnv } from "@plugins/infra/plugins/deps/plugins/python/deps";
import { SPEECH_PYTHON_DEP_ID } from "../../core";

/**
 * The speech host's Python env: MLX, parakeet-mlx, mlx-audio, websockets
 * (`../../python`). Installed only when the user sets up on-device dictation
 * or a voice; the host's source
 * runs from the checkout against it.
 */
export const speechPythonDep = defineDep({
  id: SPEECH_PYTHON_DEP_ID,
  owner: "media/speech",
  description:
    "The local speech host's Python env: MLX, parakeet-mlx and mlx-audio (on-device speech-to-text and text-to-speech)",
  sizeHint: "≈470 MB",
  source: pythonEnv({ project: "plugins/media/plugins/speech/python" }),
});
