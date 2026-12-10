import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { isHostSingleton } from "@plugins/infra/plugins/paths/core";
import { startAutoBuild, stopAutoBuild } from "./internal/auto-build";

export default {
  description:
    "Builds a registered project's app on every advance of its main, as equin's own main is: on the host's main backend, each project whose .equin/project.json names an app.build command is built (purpose auto, background lane, through the project runner) whenever its own checkout's HEAD on main has no build yet — heard from main's ref moving, the projects config changing, the backend's boot, and the build in flight ending (a burst of lands ends in one build at the final head). A build that failed at a commit is not retried there; the next advance or a person's Build is the next attempt. So the app's tile always opens the latest game.",
  onReady: () => {
    // Main alone: every backend sees the same repositories, so a worktree's
    // loop would build the same commit once per checkout.
    if (!isHostSingleton()) return;
    startAutoBuild();
  },
  onShutdown: () => stopAutoBuild(),
} satisfies MachinePluginDefinition;
