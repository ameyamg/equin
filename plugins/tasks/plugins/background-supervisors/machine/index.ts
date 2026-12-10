import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { eventField, Trigger } from "@plugins/infra/plugins/events/server";
import {
  backgroundSupervisorIconStale,
  backgroundSupervisorsListingChanged,
} from "../server";
import { backlogArrivalSource } from "./internal/backlog-source";
import { backgroundSupervisorIconJob } from "./internal/icon-job";
import { onListingChangedJob } from "./internal/listing-notice";

export default {
  description:
    "Background supervisors, desktop half: picks each role's icon with Claude Haiku from its name and description when it goes stale (created, or edited while the icon is Haiku's) — never over a person's pick; and tells a role's live session of each task entering its backlog (a `backlog` watch event routed to the session root's tree watch, delivered as an event turn once the agent is idle); and, when the listed roles change, re-sends the Background supervisors system-prompt section to every running agent it speaks to (through the mandate change notice's sendSectionNotice), since a system prompt is fixed at spawn.",
  register: [backgroundSupervisorIconJob, onListingChangedJob],
  contributions: [
    ...backlogArrivalSource,
    Trigger({
      on: backgroundSupervisorIconStale,
      do: backgroundSupervisorIconJob,
      with: { roleId: eventField("roleId") },
      oneShot: false,
    }),
    Trigger({
      on: backgroundSupervisorsListingChanged,
      do: onListingChangedJob,
      with: {},
      oneShot: false,
    }),
  ],
} satisfies MachinePluginDefinition;
