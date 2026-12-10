import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { roleSessionSuccessor } from "./internal/successor";

export default {
  description:
    "A background supervisor session's hand-off (push-and-exit's handoff tool): its Handoff.Successor claims a role session's root, so once it ends handoff's launch job opens the role's next session (openRoleSession — a new task with the role's prompt, which takes the note and runs the carries) instead of the default continuation.",
  contributions: [roleSessionSuccessor],
} satisfies ServerPluginDefinition;
