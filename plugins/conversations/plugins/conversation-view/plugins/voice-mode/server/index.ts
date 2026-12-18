import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { ReportKind } from "@plugins/reports/server";
import {
  VoiceModeFailedPayloadSchema,
  voiceModeConfig,
  voiceModeFailedFingerprint,
} from "../core";
import { renderVoiceModeFailedTask } from "./internal/voice-mode-failed-task";

export default {
  description:
    "Voice mode, server half: registers the Voice mode config — the instructions every spoken turn carries to the agent (an editable prompt with its declared variables: the reply's language and the voice's gender). Registers the voice-mode-failed report kind: the voice, the microphone or the reply's stream lost while voice mode was on, filed by the page.",
  contributions: [
    ConfigV2.Register({ descriptor: voiceModeConfig }),
    ReportKind({
      kind: "voice-mode-failed",
      schema: VoiceModeFailedPayloadSchema,
      fingerprint: voiceModeFailedFingerprint,
      meta: {
        tag: "[voice-mode-failed]",
        notif: "Voice mode stopped working",
        // Voice mode is down until the user restarts it.
        variant: "error",
        category: "error",
      },
      renderTask: renderVoiceModeFailedTask,
    }),
  ],
} satisfies ServerPluginDefinition;
