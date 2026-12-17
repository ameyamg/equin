// The speech host's web-safe contract: the session wire and the engine list.
export {
  SPEECH_PROTOCOL,
  SPEECH_SAMPLE_RATE,
  SPEECH_WS_PATH,
  SpeechClientMessageSchema,
  SpeechErrorKindSchema,
  SpeechHostMessageSchema,
  SpeechHostOpenSchema,
} from "./protocol";
export type {
  SpeechClientMessage,
  SpeechErrorKind,
  SpeechHostMessage,
  SpeechHostOpen,
} from "./protocol";
export {
  PARAKEET_ENGINE,
  PARAKEET_MODEL_DEP_ID,
  SPEECH_ENGINES,
  SPEECH_PYTHON_DEP_ID,
  speechEngine,
  speechEngineDeps,
} from "./engines";
export type { SpeechEngine } from "./engines";
