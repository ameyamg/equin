import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import {
  VoiceModeFailedPayloadSchema,
  type VoiceFailurePart,
} from "../../core";

const PART: Record<VoiceFailurePart, string> = {
  voice: "voice",
  microphone: "microphone",
  "reply-stream": "reply stream",
};

/** One-line Debug → Reports summary: which part of voice mode failed, and why. */
export function VoiceModeFailedKindView({ report }: { report: Report }) {
  const parsed = VoiceModeFailedPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;
  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {PART[d.part]}
      </Badge>
      <span className="truncate" title={d.message}>
        {d.message}
      </span>
    </Inline>
  );
}
