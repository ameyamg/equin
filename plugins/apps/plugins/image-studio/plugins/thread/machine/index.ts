import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ScratchProfile } from "@plugins/conversations/plugins/workspace/server";
import { studioThreadProfile } from "./internal/profile";

export default {
  description:
    "Image Studio threads, desktop-only half: the image-studio.thread scratch profile — CLAUDE.md = the configured thread instructions; generate_image and flag_raise; Read only, no edits, no exit_clean, so the thread stays repliable. Desktop-only because a scratch session only launches on the computer.",
  register: [ScratchProfile.define(studioThreadProfile)],
} satisfies MachinePluginDefinition;
