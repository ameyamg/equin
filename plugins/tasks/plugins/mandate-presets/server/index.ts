import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { MandateDefinitions } from "@plugins/tasks/plugins/orchestration/plugins/mandate/plugins/definitions/server";
import {
  interactiveMandate,
  subSupervisorMandate,
  supervisorMandate,
} from "../core";
import {
  interactivePolicy,
  subSupervisorPolicy,
  supervisorPolicy,
} from "../shared/policies";

export { supervisorPolicy } from "../shared/policies";
export type { SupervisorExtraGrants } from "../shared/policies";

export default {
  description:
    "Defines the named presets: what the interactive, supervisor and sub-supervisor mandates grant (MandateDefinitions.Definition), computed at every resolution — so a capability added here reaches every tree under them, running ones included. Exports supervisorPolicy(extra) for a mandate that inherits the supervisor preset (a background supervisor's).",
  contributions: [
    MandateDefinitions.Definition({
      mandate: interactiveMandate,
      policy: interactivePolicy,
    }),
    MandateDefinitions.Definition({
      mandate: supervisorMandate,
      policy: () => supervisorPolicy(),
    }),
    MandateDefinitions.Definition({
      mandate: subSupervisorMandate,
      policy: subSupervisorPolicy,
      // Stated only by `add_task`'s `supervise`, under the supervisor it
      // answers to: never picked by hand, and a sub-supervisor re-filed out of
      // its tree to the root leads on its own — a supervisor.
      owned: { refiledAs: supervisorMandate },
    }),
  ],
} satisfies ServerPluginDefinition;
