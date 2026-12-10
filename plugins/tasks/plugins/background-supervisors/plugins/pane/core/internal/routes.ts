import { defineRoute } from "@plugins/primitives/plugins/pane/core";

/** The Supervisors pane, in the agent manager: every role and ad-hoc supervisor. */
export const supervisorsRoute = defineRoute({
  id: "supervisors",
  segment: "supervisors",
});

/** One background supervisor: its inline settings, session, backlog and sessions. */
export const backgroundSupervisorRoute = defineRoute({
  id: "supervisor-role",
  segment: "role/:roleId",
  parent: supervisorsRoute,
});

/** The pinned "Supervisor instructions" entry: the prompts every supervisor shares. */
export const supervisorsSharedRoute = defineRoute({
  id: "supervisors-shared",
  segment: "all",
  parent: supervisorsRoute,
});
