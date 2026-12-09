// Image Studio threads, web-safe half: the profile and category ids, the
// thread input, the config (model, instructions) and the first message.
export {
  IMAGE_STUDIO_CATEGORY_ID,
  IMAGE_STUDIO_THREAD_PROFILE,
} from "./internal/ids";
export { StudioThreadInputSchema } from "./internal/input";
export type { StudioThreadInput } from "./internal/input";
export {
  STUDIO_THREAD_TEMPLATE,
  STUDIO_THREAD_VARIABLES,
} from "./internal/instructions";
export { imageStudioConfig } from "./internal/config";
export {
  describeSettings,
  studioThreadFirstPrompt,
} from "./internal/first-prompt";
export type { ThreadFocus, ThreadRequest } from "./internal/first-prompt";
