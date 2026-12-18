/**
 * Talking over the voice with the REAL speech host, the microphone a recorded
 * WAV (the harness's fake capture device): the `voice-mode/scripted` exhibit
 * is turned on, and its reply streamed `--reply-at-ms` into the file — the
 * file plays from the microphone's opening, timed by the transcribe session's
 * `open` (sent once the capture runs) — typically the reply's own voice leaking back
 * (its echo), with the user's words, a cough or an "mm-hmm" over it.
 *
 * Nothing is played: every Chromium the harness launches has its audio output
 * disabled, so the voice is generated and scheduled but never reaches a device
 * — and the echo in the file is never cancelled (the worst case: no echo
 * cancellation at all).
 *
 * Prints, per run: every `stop` the page sent the voice (ms into the file),
 * every turn sent and what it did (`send` / `send now` / `stop` / `silence`),
 * and the sentences said. `--expect cut|none` turns that into a pass/fail.
 * The time from the user's first voiced frame to the voice silenced is in the
 * page's `voice-mode` log (`~/.equin/worktrees/<wt>/logs/voice-mode.jsonl`).
 *
 * Usage:
 *   ./equin run plugins/conversations/plugins/conversation-view/plugins/voice-mode/e2e/barge-in-wav.ts \
 *     --wav <16 kHz mono WAV> [--reply-at-ms 6000] [--listen-s 25] [--expect cut|none]
 */

import {
  arg,
  boot,
  pathUrl,
  report,
  requireArg,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["arguments"],
    why: "Needs a recorded WAV and the speech host's engines installed on this machine.",
  },
} satisfies E2eScript;

const wav = requireArg("wav", "usage: --wav <16 kHz mono WAV>");
const replyAtMs = Number(arg("reply-at-ms", "6000"));
const listenMs = Number(arg("listen-s", "25")) * 1000;
const expect = arg("expect");
if (expect !== undefined && expect !== "cut" && expect !== "none")
  throw new Error("--expect takes cut or none");

const r = report(
  `voice mode · talked over, real engines · ${wav.split("/").at(-1)}`,
);
const STATE = "text=/^Session: /";

await withBrowser(
  async ({ session }) => {
    const { page } = await session({ viewport: { width: 1000, height: 900 } });
    let t0 = 0;
    /** When the microphone opened: the file's start. */
    let micAt: number | null = null;
    const stops: number[] = [];
    const says: string[] = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes("/ws/media/speech")) return;
      ws.on("framesent", ({ payload }) => {
        if (typeof payload !== "string") return;
        const m = JSON.parse(payload) as {
          t: string;
          text?: string;
          capability?: string;
        };
        if (m.t === "open" && m.capability === "transcribe")
          micAt = performance.now();
        if (m.t === "stop")
          stops.push(Math.round(performance.now() - (micAt ?? t0)));
        if (m.t === "say" && m.text !== undefined) says.push(m.text);
      });
    });

    await boot(page, pathUrl("/debug/exhibit/voice-mode/scripted"), {
      marker: STATE,
    });
    const state = page.locator(STATE).first();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });

    t0 = performance.now();
    await button("Turn on").click();
    const ready = await waitFor(
      async () => await state.innerText(),
      (t) => t.startsWith("Session: ready · ear: listening"),
      { timeoutMs: 60_000 },
    );
    r.ok(
      "the voice and the microphone open",
      ready.ok,
      await state.innerText(),
    );
    if (micAt === null) throw new Error("the microphone never opened");
    const wait = replyAtMs - (performance.now() - micAt);
    if (wait < 0)
      throw new Error(
        `the engines took ${Math.round(performance.now() - micAt)} ms past the microphone to open, past --reply-at-ms ${replyAtMs}: lead the WAV with more silence`,
      );
    await page.waitForTimeout(wait);
    await button("Stream a reply").click();
    await page.waitForTimeout(listenMs);

    const sent = await page.locator("[data-sent-turn]").allInnerTexts();
    const intents = (
      await page.locator("[data-turn-intents]").innerText()
    ).replace(/^Turns: /, "");
    console.log(`stops (ms into the file): ${stops.join(", ") || "none"}`);
    console.log(`turns: ${intents}`);
    for (const t of sent)
      console.log(`sent: ${t.split("<voice-mode")[0]!.trim()}`);
    for (const t of sent) {
      const heard = /heard up to: (.*?)\. If that/.exec(t)?.[1];
      if (heard) console.log(`  heard up to: ${heard}`);
    }
    console.log(`said: ${says.join(" | ")}`);
    if (expect === "cut") {
      r.ok("the voice was stopped", stops.length > 0, stops.join(", "));
    } else if (expect === "none") {
      r.eq("the voice was never stopped", stops.length, 0);
      r.eq("no turn was sent", sent.length, 0);
    }
  },
  { microphone: { wav } },
);

await r.finish();
