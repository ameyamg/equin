import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { IdKinds } from "@plugins/ids/server";
import { LiveColumns } from "@plugins/network/plugins/live/server";
import {
  createBackgroundSupervisor,
  deleteBackgroundSupervisor,
  publishBackgroundSupervisorListing,
  setTaskSupervisor,
  backgroundSupervisorIdKind,
  updateBackgroundSupervisor,
  supervisorPromptConfig,
} from "../core";
import { backgroundSupervisorDefinition } from "./internal/mandate";
import { roleSessionLaunchSection } from "./internal/launch-section";
import {
  backgroundSupervisorCapability,
  backgroundSupervisorOwnerClaim,
} from "./internal/owner-claim";
import {
  backgroundSupervisorsServed,
  taskSupervisorsServed,
} from "./internal/resources";
import {
  handleCreateBackgroundSupervisor,
  handleDeleteBackgroundSupervisor,
  handlePublishBackgroundSupervisorListing,
  handleSetTaskSupervisor,
  handleUpdateBackgroundSupervisor,
} from "./internal/routes";
import "./internal/saved-icons";
import {
  supervisorPromptSection,
  backgroundSupervisorsSection,
} from "./internal/sections";
import { tasksSupervisor } from "./internal/tables";
import {
  backgroundSupervisorBacklogArrived,
  backgroundSupervisorIconStale,
  backgroundSupervisorsListingChanged,
} from "./internal/tables-events";

export {
  createRole,
  fileSystemBacklogTask,
  fileToBacklog,
  getBackgroundSupervisor,
  handOffToBacklog,
  isInRoleBacklog,
  isSessionRoot,
  listBackgroundSupervisors,
  liveSessionOf,
  lockRoleSessions,
  newestEndedSessionOf,
  roleBacklog,
  roleBacklogSql,
  roleOfConversation,
  routeRefusal,
  setTaskBackgroundSupervisor,
  supervisorOfTask,
  unknownRoleMessage,
} from "./internal/roles";
export type {
  BacklogFiling,
  CreateRoleInput,
  RoleTaskRow,
  RouteRefusal,
} from "./internal/roles";
export { BACKLOG_READ_LIMIT } from "./internal/roles";
export { _backgroundSupervisors, tasksSupervisor } from "./internal/tables";
export {
  backgroundSupervisorBacklogArrived,
  backgroundSupervisorIconStale,
  backgroundSupervisorsListingChanged,
} from "./internal/tables-events";
export { BACKGROUND_SUPERVISORS_SECTION_ID } from "./internal/sections";
export type {
  BackgroundSupervisorBacklogArrivedPayload,
  BackgroundSupervisorIconStalePayload,
} from "./internal/tables-events";

export default {
  description:
    "Background supervisors, data half: the background_supervisors table (name, Haiku-picked icon with a person's override, listed, description, prompt, the queue section its sessions land in — contributed as Queue.LaunchSection, and its workspace, given to its session roots and backlog filings) served whole as background-supervisors.all with its create / edit / delete endpoints; the per-task owner (tasks_ext_supervisor, a background supervisor's id, exposed as the `supervisor` field — labelled Background supervisor — of every task list, routed by PUT /api/tasks/:taskId/supervisor); filing into a background supervisor's backlog (fileToBacklog — a root task it owns, never armed) and handing an existing task to one (handOffToBacklog — the same end state); the background-supervisor mandate (the supervisor preset plus the background supervisor powers on the root) and its ownership claim (a background supervisor owns its backlog and session trees, so its session manages them); the system-prompt sections listing the listed background supervisors to agents that may file into a backlog (creating, deleting, listing or unlisting a role emits the listing-changed event, a name or description edit only once committed — POST …/publish-listing, never per autosave; the desktop half re-sends the section to running agents), and the shared supervisor prompt (a config) for every supervisor root.",
  httpRoutes: {
    [createBackgroundSupervisor.route]: handleCreateBackgroundSupervisor,
    [updateBackgroundSupervisor.route]: handleUpdateBackgroundSupervisor,
    [deleteBackgroundSupervisor.route]: handleDeleteBackgroundSupervisor,
    [publishBackgroundSupervisorListing.route]:
      handlePublishBackgroundSupervisorListing,
    [setTaskSupervisor.route]: handleSetTaskSupervisor,
  },
  contributions: [
    IdKinds.Kind({ kind: backgroundSupervisorIdKind }),
    ConfigV2.Register({ descriptor: supervisorPromptConfig }),
    ...backgroundSupervisorsServed.declare,
    ...taskSupervisorsServed.declare,
    LiveColumns.Expose(tasksSupervisor),
    backgroundSupervisorDefinition,
    roleSessionLaunchSection,
    backgroundSupervisorCapability,
    backgroundSupervisorOwnerClaim,
    backgroundSupervisorsSection,
    supervisorPromptSection,
  ],
  register: [
    backgroundSupervisorIconStale,
    backgroundSupervisorBacklogArrived,
    backgroundSupervisorsListingChanged,
  ],
} satisfies ServerPluginDefinition;
