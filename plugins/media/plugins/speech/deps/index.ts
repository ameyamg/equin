// The speech host's dependencies, collected into infra/deps' registry through
// the `default` array (Debug → Dependencies, `./equin deps install <id>`).
// Nothing here is installed until the user sets up on-device dictation.
import { parakeetModelDep } from "./internal/parakeet-model";
import { speechPythonDep } from "./internal/speech-python";

export {
  parakeetModelDep,
  PARAKEET_MODEL_CONFIG_FILE,
} from "./internal/parakeet-model";
export { speechPythonDep } from "./internal/speech-python";

export default [speechPythonDep, parakeetModelDep];
