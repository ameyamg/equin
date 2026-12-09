import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { adoptBacklogTask, launchRoleSession } from "../core";
import {
  handleAdoptBacklogTask,
  handleLaunchRoleSession,
} from "./internal/launch";
import {
  adoptTaskTool,
  backlogTool,
  createRoleTool,
  launchRoleSessionTool,
  routeTaskTool,
} from "./internal/tools";

export { openRoleSession } from "./internal/launch";
export { BacklogSection } from "./internal/backlog-section";
export type { BacklogSectionSpec } from "./internal/backlog-section";

export default {
  description:
    "Supervisor role sessions: POST /api/supervisor-roles/:id/sessions opens the role's live session or launches one (one live session per role — a root task stating the supervisor-role mandate, owned by the role, its brief the role's prompt, its workspace the role's effective one, armed at once), POST …/:id/backlog/:taskId/adopt (the Supervisors pane's Adopt: into the live session, launching one when none is live), and the role powers' MCP tools, gated on the role capability: backlog (list the role's backlog), adopt_task (move a backlog task under the live session's root, wired after any `after` tasks in the same transaction, then armed unless start is manual) and route_task (hand a task the role or a sub-role owns to another role), create_role (a sub-role of the caller's role, listed, its workspace inherited unless given) and launch_role_session (open a session of a sub-role, at any depth, through openRoleSession). Hand-offs (tasks/orchestration/handoff's task_handoffs; the handoff child's successor claims a role session's root, so handoff.launch opens the role's next session): the role's next launch, whichever path launches it, takes the newest ended session's pending note (pendingHandoffOf + consumeHandoff on its transaction) — the role's prompt then the note as its brief, the carries (the open decisions) run, the ended session's open tasks moved under the new root only when the hand-off asked for it.",
  httpRoutes: {
    [launchRoleSession.route]: handleLaunchRoleSession,
    [adoptBacklogTask.route]: handleAdoptBacklogTask,
  },
  register: [
    backlogTool,
    adoptTaskTool,
    routeTaskTool,
    createRoleTool,
    launchRoleSessionTool,
  ],
} satisfies ServerPluginDefinition;
