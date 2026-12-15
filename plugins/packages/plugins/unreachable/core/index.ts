export {
  classifyNetworkError,
  UNREACHABLE_CODES,
  UnreachableError,
  unreachableCodeOf,
  type UnreachableCode,
} from "./internal/unreachable";
export { unreachableCodeOfText } from "./internal/text";
export {
  unreachableFailure,
  unreachableFailureIn,
  UnreachableFailureSchema,
  type UnreachableFailure,
} from "./internal/failure";
