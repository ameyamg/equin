import type { CentralPluginDefinition } from "@plugins/framework/plugins/central-core/core";
import { anthropicAdminAuthRegistration } from "./internal/register";

export default {
  description:
    "Anthropic Admin API-key provider. The key is stored in the central auth token store (encrypted, shared across worktrees), accepted only once the Admin API answers with it (GET /v1/organizations/me, a read), and handed to main only (refused for other checkouts: an Admin key manages the organization — its API keys, members and workspaces).",
  register: [anthropicAdminAuthRegistration],
} satisfies CentralPluginDefinition;
