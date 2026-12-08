import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { approveGrant, closeGrant, denyGrant } from "../core";
import {
  handleApproveGrant,
  handleCloseGrant,
  handleDenyGrant,
} from "./internal/handlers";
import { forkExclusions } from "./internal/fork";

export default {
  description:
    "Main's write gate, desktop-only half — answering an agent's request: POST …/grants/:grantId/approve checks the signed statement (or the click allowed before the first passkey), opens the window and types its token into the conversation that asked (closed again when it cannot be reached), and enqueues its expiry; …/deny and …/close tell the agent. Only the user's own browser may call them. Leaves all five of its tables out of worktree forks: they are main's own.",
  // Main-only tables, left out of every worktree fork (forking is the computer's).
  contributions: [...forkExclusions],
  httpRoutes: {
    [approveGrant.route]: handleApproveGrant,
    [denyGrant.route]: handleDenyGrant,
    [closeGrant.route]: handleCloseGrant,
  },
} satisfies MachinePluginDefinition;
