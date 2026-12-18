import { useEffect, useRef } from "react";
import { useConfigResult } from "@plugins/config_v2/web";
import { usePreferredVoice } from "@plugins/media/plugins/speech/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";
import { voiceModeConfig } from "../../core";
import { renderSpokenTurn } from "../internal/render-spoken-turn";
import { useVoiceListening } from "../internal/use-voice-listening";
import { REPLY_LANGUAGE } from "../internal/use-voice-mode";
import {
  clearVoiceStartEar,
  dispatchVoiceStart,
  publishVoiceStartEar,
  useVoiceStartState,
  voiceStartLauncher,
  voiceStartLaunched,
} from "../internal/voice-start-store";
import { useVoiceModeOn } from "../internal/voice-mode-store";

const LOG = "voice-mode";

/**
 * The ear of a conversation started by voice (`Core.Root`, page scope): it
 * outlives the composer the wave was pressed in, which the new conversation
 * replaces. It hears the first turn and launches the task with it, keeps
 * hearing while the task and its agent are made, and hands the microphone to
 * the conversation's voice mode at a quiet moment (`voiceStart`, core).
 * Nothing plays here: no reply exists yet.
 */
export function VoiceStartHost() {
  const { phase } = useVoiceStartState();
  // Nothing is read or opened on a page that starts nothing.
  return phase === "hearing" || phase === "launching" || phase === "opened" ? (
    <VoiceStartEar />
  ) : null;
}

/** The start's ear, mounted while the start runs; unmounted, its microphone closes. */
function VoiceStartEar() {
  const state = useVoiceStartState();
  const config = useConfigResult(voiceModeConfig);
  const template = foldResource(config, {
    loading: () => null,
    error: (err) => {
      throw err;
    },
    ready: (c) => c.instructions,
  });
  const preferred = usePreferredVoice(REPLY_LANGUAGE);
  // The ear opens once the turn can be written as sent: the note and the
  // voice that will answer are known.
  const on = template !== null && preferred.kind === "ready";

  const listening = useVoiceListening({
    on,
    // Nothing plays before the conversation exists.
    voicing: false,
    audible: false,
    spoken: () => [],
    onTurn(turn) {
      // Checked before the turn moves the start on: a throw after it would
      // leave it launching with nothing launched.
      const launch = voiceStartLauncher();
      if (template === null || preferred.kind !== "ready" || launch === null)
        throw new Error("voice start: a turn heard with nothing to launch it");
      const action = dispatchVoiceStart({ kind: "turn", words: turn.text });
      if (action.kind !== "launch") return;
      const prompt = renderSpokenTurn(action.words, {
        template,
        voice: preferred.voice,
        cut: null,
      });
      const askedAt = performance.now();
      clientLog(
        LOG,
        `voice start: launching ${Math.round(askedAt - turn.voiceEndedAt)} ms after the voice was last heard (${action.words.length} chars)`,
      );
      launch({ words: action.words, prompt }).then(
        (outcome) => {
          if (outcome.kind === "started")
            clientLog(
              LOG,
              `${outcome.conversationId} voice start: the task exists ${Math.round(performance.now() - turn.voiceEndedAt)} ms after the end of speech (launch answered in ${Math.round(performance.now() - askedAt)} ms)`,
            );
          voiceStartLaunched(action.start, outcome, turn.voiceEndedAt);
        },
        (err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          clientLog(LOG, `voice start: the launch failed: ${message}`);
          dispatchVoiceStart({
            kind: "launch-failed",
            start: action.start,
            message,
          });
        },
      );
    },
    onDropped: () => undefined,
    onCut: () => {
      throw new Error("voice start: a cut-in with no voice playing");
    },
    onDuck: () => undefined,
  });

  // The surfaces draw what this ear hears; the reducer hands over only when
  // nothing is being heard or held.
  const { session, phase, heard } = listening;
  useEffect(() => {
    publishVoiceStartEar({ session, phase, heard });
  }, [session, phase, heard]);
  useEffect(() => clearVoiceStartEar, []);
  // Quiet: no turn being heard or held, AND no voice lately — the engine's
  // words trail the voice, so a user who just started talking has none yet.
  const quiet = phase === "quiet" && !listening.voiced;
  useEffect(() => {
    dispatchVoiceStart({ kind: "ear", quiet });
  }, [quiet]);

  // Voice mode off for the conversation before it took the microphone (End,
  // or it was left): the start ends with it.
  const opened = state.phase === "opened" ? state.conversationId : null;
  const openedOn = useVoiceModeOn(opened ?? "");
  const wasOnRef = useRef(false);
  useEffect(() => {
    if (opened === null) {
      wasOnRef.current = false;
      return;
    }
    if (openedOn) wasOnRef.current = true;
    else if (wasOnRef.current)
      dispatchVoiceStart({ kind: "lost", conversationId: opened });
  }, [opened, openedOn]);

  return null;
}
