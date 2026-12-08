import type { CentralPluginDefinition } from "@plugins/framework/plugins/central-core/core";
import { runwareAuthRegistration } from "./internal/register";

export default {
  description:
    "Runware API-key provider. The key is stored in the central auth token store (encrypted, shared across worktrees), accepted only once Runware knows it (an account read, nothing generated), and handed to worktree builds too (cannot-write: it spends the Runware balance and reads only its own Runware workspace's account), so a worktree can test generation.",
  register: [runwareAuthRegistration],
} satisfies CentralPluginDefinition;
