import { defineDep } from "@plugins/infra/plugins/deps/deps";
import { pythonEnv } from "@plugins/infra/plugins/deps/plugins/python/deps";
import { SPEECH_PYTHON_DEP_ID } from "../../core";

/**
 * The speech host's Python env: MLX, parakeet-mlx, websockets (`../../python`).
 * Installed only when the user sets up on-device dictation; the host's source
 * runs from the checkout against it.
 */
export const speechPythonDep = defineDep({
  id: SPEECH_PYTHON_DEP_ID,
  owner: "media/speech",
  description:
    "The local speech host's Python env: MLX and parakeet-mlx (on-device speech-to-text)",
  sizeHint: "≈300 MB",
  source: pythonEnv({ project: "plugins/media/plugins/speech/python" }),
});
