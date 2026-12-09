import type { GenerationSettings } from "@plugins/media/plugins/image-gen/plugins/providers/core";

/** The request a thread is opened about, as its first message names it. */
export interface ThreadRequest {
  id: string;
  prompt: string;
  model: string;
  settings: GenerationSettings;
}

/** The image the user has in focus, if one is ready. */
export interface ThreadFocus {
  id: string;
  attachmentId: string;
}

/** The settings in words: `square · medium · ×2 · transparent`. */
export function describeSettings(settings: GenerationSettings): string {
  return [
    settings.size,
    ...(settings.quality === null ? [] : [settings.quality]),
    `×${settings.count}`,
    ...(settings.transparent ? ["transparent"] : []),
  ].join(" · ");
}

/**
 * A Studio thread's first message: the request it was opened about (prompt,
 * model, settings), the focused image as a markdown image (`![](/api/
 * attachments/…)`, so the agent sees it) with its id for `references`, then
 * the user's words.
 */
export function studioThreadFirstPrompt(
  request: ThreadRequest,
  focus: ThreadFocus | null,
  words: string,
): string {
  const lines = [
    `I'm working on images in Image Studio, request \`${request.id}\`.`,
    "",
    `Prompt: ${request.prompt}`,
    `Model: \`${request.model}\` · ${describeSettings(request.settings)}`,
    "",
  ];
  if (focus !== null) {
    lines.push(
      `The image I'm looking at (\`${focus.id}\`):`,
      "",
      `![${focus.id}](/api/attachments/${focus.attachmentId})`,
      "",
    );
  }
  lines.push(words.trim());
  return lines.join("\n");
}
