import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { attemptWorkServed } from "./internal/resource";
import { repositoryRefsServed } from "./internal/repository-refs";

export {
  followRepositoryRefs,
  projectCheckoutOf,
  repositoryRefsServed,
} from "./internal/repository-refs";

export default {
  description:
    "The attempt-work live value, desktop-only half: where an attempt stands relative to `main`, measured from git in the attempt's checkout (equin's or a registered project's; a project's refs heard through its checkout as attempt-work.repository-refs), so a host without the computer answers it unavailable.",
  contributions: [
    ...attemptWorkServed.declare,
    ...repositoryRefsServed.declare,
  ],
} satisfies MachinePluginDefinition;
