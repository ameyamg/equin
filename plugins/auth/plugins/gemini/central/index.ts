import type { CentralPluginDefinition } from "@plugins/framework/plugins/central-core/core";
import { geminiAuthRegistration } from "./internal/register";

export default {
  description:
    "Gemini API-key provider. The key is stored in the central auth token store (encrypted, shared across worktrees) and accepted only once the Gemini API answers a model list with it.",
  register: [geminiAuthRegistration],
} satisfies CentralPluginDefinition;
