import { defineScratchProfile } from "@plugins/conversations/plugins/workspace/server";
import { getConfig } from "@plugins/config_v2/server";
import { renderPrompt } from "@plugins/packages/plugins/prompt-template/core";
import { GENERATE_IMAGE_TOOL } from "@plugins/media/plugins/image-gen/plugins/images/machine";
import {
  IMAGE_STUDIO_THREAD_PROFILE,
  StudioThreadInputSchema,
  imageStudioConfig,
} from "../../core";

/** The thread's CLAUDE.md: the configured template, filled. */
function threadInstructions(template: string): string {
  const rendered = renderPrompt(template, { tool: GENERATE_IMAGE_TOOL });
  if (!rendered.ok) {
    throw new Error(
      `[image-studio.thread] the thread instructions (Settings → Config → Image Studio) name unknown variables: ${rendered.unknown.map((n) => `{{${n}}}`).join(", ")}`,
    );
  }
  return rendered.text;
}

/**
 * A Studio thread's workspace: an empty scratch dir whose CLAUDE.md is the
 * thread instructions. Its tools are `generate_image` (it sees what it makes)
 * and `flag_raise`; it reads files (an attachment the user points at) and
 * writes none. No `exit_clean`: it ends its turn, so the user keeps replying
 * from the canvas.
 */
export const studioThreadProfile = defineScratchProfile({
  id: IMAGE_STUDIO_THREAD_PROFILE,
  label: "Image Studio thread",
  description:
    "Image Studio: an image assistant iterating on one request with the user — it makes images with generate_image, continuing from the image in focus.",
  inputSchema: StudioThreadInputSchema,
  instructions: () =>
    threadInstructions(getConfig(imageStudioConfig).instructions),
  mcpTools: [GENERATE_IMAGE_TOOL, "flag_raise"],
  permissions: {
    allow: ["Read"],
    deny: ["Write", "Edit", "NotebookEdit", "Bash"],
  },
});
