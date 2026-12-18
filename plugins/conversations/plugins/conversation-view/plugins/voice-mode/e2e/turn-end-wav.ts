/**
 * Where turns end, on the REAL speech host, the microphone a recorded WAV
 * (the harness's fake capture device, nothing played): the
 * `voice-mode/ear` exhibit — voice mode's ear alone, no voice, no agent —
 * hears the file, and every turn it would send is printed with when it was
 * sent, in ms into the file.
 *
 * With `--manifest` (a JSON list of the file's clips: `{ wav, kind: "hes" |
 * "fin", text, start_s, end_s }`, `wav` the index in `--wav-index`), each
 * clip is scored: a hesitant clip (`hes`, a pause of 1–3 s inside the
 * sentence) must come out as ONE turn sent after its last word (cut: a turn
 * sent before the clip's end); a finished one (`fin`) as one turn, timed from
 * the clip's last voiced sample to the turn sent. Prints one JSON line per
 * clip (`TURN-END {…}`) for a caller to aggregate.
 *
 * Usage:
 *   ./equin run plugins/conversations/plugins/conversation-view/plugins/voice-mode/e2e/turn-end-wav.ts \
 *     --wav <16 kHz mono WAV> [--manifest <json> --wav-index <n>] [--tail-s 8]
 */

import { readFile } from "node:fs/promises";
import {
  arg,
  flag,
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

interface Clip {
  wav: number;
  kind: "hes" | "fin";
  lang: string;
  voice: string;
  text: string;
  pause_ms: number;
  start_s: number;
  end_s: number;
}

const wav = requireArg("wav", "usage: --wav <16 kHz mono WAV>");
const manifestPath = arg("manifest");
const wavIndex = Number(arg("wav-index", "0"));
const tailMs = Number(arg("tail-s", "8")) * 1000;
const clips: Clip[] = manifestPath
  ? (JSON.parse(await readFile(manifestPath, "utf8")) as Clip[]).filter(
      (c) => c.wav === wavIndex,
    )
  : [];
const fileMs = await wavDurationMs(wav);

const r = report(`voice mode · where turns end · ${wav.split("/").at(-1)}`);
const STATE = "text=/^Ear: /";

/** A WAV's duration from its header (16-bit mono PCM, as the harness takes it). */
async function wavDurationMs(path: string): Promise<number> {
  const file = await readFile(path);
  let rate = 0;
  for (let at = 12; at + 8 <= file.length;) {
    const id = file.toString("ascii", at, at + 4);
    const size = file.readUInt32LE(at + 4);
    if (id === "fmt ") rate = file.readUInt32LE(at + 12);
    if (id === "data") return (size / 2 / rate) * 1000;
    at += 8 + size + (size % 2);
  }
  throw new Error(`${path}: no data chunk`);
}

await withBrowser(
  async ({ session }) => {
    const { page } = await session({ viewport: { width: 900, height: 900 } });
    // When the page asked for the microphone: the file's start, in page time.
    await page.addInitScript(() => {
      const media = navigator.mediaDevices as MediaDevices | undefined;
      if (!media) return;
      const asked = media.getUserMedia.bind(media);
      media.getUserMedia = (c) => {
        const w = window as unknown as { __micAt?: number };
        w.__micAt ??= performance.now();
        return asked(c);
      };
      // The speech session's own messages, each way (audio frames counted),
      // for `--wire`: what the host said, and when.
      const wire: string[] = [];
      (window as unknown as { __wire: string[] }).__wire = wire;
      const Native = window.WebSocket;
      let frames = 0;
      class Tapped extends Native {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          this.addEventListener("message", (e: MessageEvent) => {
            if (typeof e.data === "string")
              wire.push(`${Math.round(performance.now())} < ${e.data}`);
          });
        }
        override send(data: Parameters<WebSocket["send"]>[0]): void {
          if (typeof data === "string")
            wire.push(`${Math.round(performance.now())} > ${data}`);
          else if (++frames % 50 === 0)
            wire.push(
              `${Math.round(performance.now())} > audio frame ${frames}`,
            );
          super.send(data);
        }
      }
      window.WebSocket = Tapped;
    });
    await boot(page, pathUrl("/debug/exhibit/voice-mode/ear"), {
      marker: STATE,
    });
    const state = page.locator(STATE).first();
    await page.getByRole("button", { name: "Turn on", exact: true }).click();
    const ready = await waitFor(
      async () => await state.innerText(),
      (t) => t.startsWith("Ear: listening"),
      { timeoutMs: 90_000 },
    );
    r.ok("the microphone opens", ready.ok, await state.innerText());
    const micAt = await page.evaluate(
      () => (window as unknown as { __micAt?: number }).__micAt ?? null,
    );
    if (micAt === null)
      throw new Error("the page never asked for the microphone");
    const elapsed = await page.evaluate((at) => performance.now() - at, micAt);
    await page.waitForTimeout(Math.max(0, fileMs - elapsed) + tailMs);

    const turns = await page.locator("[data-ear-turn]").evaluateAll((els) =>
      els.map((el) => ({
        text: el.textContent ?? "",
        sentAt: Number(el.getAttribute("data-sent-at")),
        voiceEndedAt: Number(el.getAttribute("data-voice-ended-at")),
      })),
    );
    const phases = await page.locator("[data-ear-phases]").innerText();
    console.log(`at the end: ${await state.innerText()}`);
    if (flag("wire")) {
      const wire = await page.evaluate(
        () => (window as unknown as { __wire: string[] }).__wire,
      );
      for (const line of wire) {
        const [at, ...rest] = line.split(" ");
        console.log(`wire ${Math.round(Number(at) - micAt)} ${rest.join(" ")}`);
      }
    }
    const sent = turns.map((t) => ({
      text: t.text,
      atMs: Math.round(t.sentAt - micAt),
      gateMs: Math.round(t.sentAt - t.voiceEndedAt),
    }));
    for (const t of sent)
      console.log(
        `sent at ${t.atMs} ms (${t.gateMs} ms after the voice): ${t.text}`,
      );
    console.log(
      `phases (ms into the file): ${phases
        .split(" ")
        .map((p) => {
          const [name, at] = p.split("@");
          return `${name}@${Math.round(Number(at) - micAt)}`;
        })
        .join(" ")}`,
    );

    // Each clip: the turns sent from its start to the next clip's start.
    for (const [i, c] of clips.entries()) {
      const from = c.start_s * 1000;
      const to = clips[i + 1] ? clips[i + 1]!.start_s * 1000 : Infinity;
      const mine = sent.filter((t) => t.atMs >= from && t.atMs < to);
      const endMs = c.end_s * 1000;
      const cut = mine.some((t) => t.atMs < endMs);
      const after = mine.find((t) => t.atMs >= endMs);
      console.log(
        `TURN-END ${JSON.stringify({
          kind: c.kind,
          lang: c.lang,
          voice: c.voice,
          text: c.text,
          pauseMs: c.pause_ms,
          turns: mine.length,
          cut,
          endToSentMs: after ? Math.round(after.atMs - endMs) : null,
          gateMs: after?.gateMs ?? null,
          sent: mine.map((t) => t.text),
        })}`,
      );
    }
    r.ok("turns were heard", sent.length > 0, `${sent.length} turns`);
  },
  { microphone: { wav } },
);

await r.finish();
