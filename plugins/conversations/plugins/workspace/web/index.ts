import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { projectsConfig } from "../core";
// Side-effect registration only: see ./internal/register.
import "./internal/register";

export default {
  description:
    "Workspace web presence: eagerly registers the boot-preloaded workspace.catalog live value (every workspace a task can name) so boot-snapshot can hydrate it before first paint; registers the projects config (the external repositories agents can run in) for Settings → Config.",
  contributions: [ConfigV2.WebRegister({ descriptor: projectsConfig })],
} satisfies PluginDefinition;
