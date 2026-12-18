import type { ReportRow } from "@plugins/reports/server";
import { VOICE_FAILURE_LABEL, VoiceModeFailedPayloadSchema } from "../../core";

/** The task an investigation of a `voice-mode-failed` report starts from. */
export function renderVoiceModeFailedTask(row: ReportRow): {
  title: string;
  description: string;
} {
  const data = VoiceModeFailedPayloadSchema.parse(row.data);
  const noisePrefix = row.noise ? "[noise] " : "";
  const rawTitle = `${noisePrefix}[voice-mode-failed] ${VOICE_FAILURE_LABEL[data.part]}: ${data.message}`;
  const title =
    rawTitle.length > 120 ? `${rawTitle.slice(0, 117)}...` : rawTitle;
  const lines = [
    `**${VOICE_FAILURE_LABEL[data.part]} while voice mode was on** in ${data.conversationId}: ${data.message}`,
    "",
    "The voice mode surface turned yellow and stopped there: a lost speech session is never reopened on its own (media/speech: one-shot sockets), so the user had to press Restart voice or End.",
    "",
    "**Where to look**",
    "- The incident Timeline (`get_timeline`) at the report's first sighting: a backend boot at that moment means the speech host died with its backend (it is the backend's child).",
    `- \`logs/voice-mode.jsonl\` of the worktree, lines for ${data.conversationId}: what was being said and heard just before.`,
    "",
    "**Report**",
    `- **Source:** ${row.source}`,
    `- **Worktree:** ${row.worktree}`,
    `- **Count:** ${row.count}`,
    `- **URL:** ${row.url ?? "—"}`,
  ];
  return { title, description: lines.join("\n") };
}
