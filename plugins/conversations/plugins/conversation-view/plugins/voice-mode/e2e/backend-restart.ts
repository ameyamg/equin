/**
 * Voice mode across a backend restart, on the REAL speech host: the
 * `voice-mode/scripted` exhibit is turned on, its reply streamed slowly, and
 * while a sentence is being said this checkout's backend is hot-restarted
 * through the gateway (`POST /gateway/worktrees/<ns>/restart` — the swap
 * main's auto-build does). The speech host is the backend's child and the
 * page's speech sockets go through its relay, so both sessions lose their
 * link at the swap.
 *
 * Checks: both sessions come back on their own (a second speak and
 * transcribe socket, each `ready`), the surface says "Reconnecting" meanwhile
 * and never turns yellow, every sentence handed to the voice is spoken in
 * the end (one cut while it was made is said again), and — with `--wav` holding speech
 * after `--speech-at-s` — a turn said after the restart is heard and sent.
 * Prints the time from the link's loss to each session's `ready`.
 *
 * Nothing is played: the harness's Chromium has no audio output.
 *
 * Usage:
 *   ./equin run plugins/conversations/plugins/conversation-view/plugins/voice-mode/e2e/backend-restart.ts \
 *     --wav <16 kHz mono WAV: silence, then a sentence> [--listen-s 50]
 */

import {
  agentFetch,
  arg,
  boot,
  pathUrl,
  report,
  requireArg,
  targetNamespace,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["arguments", "stateful"],
    why: "Hot-restarts this checkout's backend through the gateway, and needs a recorded WAV and the speech host's engines installed on this machine.",
  },
} satisfies E2eScript;

const wav = requireArg("wav", "usage: --wav <16 kHz mono WAV>");
const listenMs = Number(arg("listen-s", "50")) * 1000;

const r = report("voice mode · a backend restart while the voice speaks");
const STATE = "text=/^Session: /";
const ns = targetNamespace();

interface Sock {
  capability: string | null;
  openedAt: number;
  readyAt: number | null;
  closedAt: number | null;
  audioIn: number;
  audioOut: number;
}

await withBrowser(
  async ({ session }) => {
    const { page } = await session({ viewport: { width: 1000, height: 900 } });
    const t0 = performance.now();
    const at = () => Math.round(performance.now() - t0);
    const socks: Sock[] = [];
    const said = new Map<string, string>();
    const sayCount = new Map<string, number>();
    const spoken = new Set<string>();
    page.on("websocket", (ws) => {
      if (!ws.url().includes("/ws/media/speech")) return;
      const s: Sock = {
        capability: null,
        openedAt: at(),
        readyAt: null,
        closedAt: null,
        audioIn: 0,
        audioOut: 0,
      };
      socks.push(s);
      ws.on("framesent", ({ payload }) => {
        if (typeof payload !== "string") {
          s.audioOut++;
          return;
        }
        const m = JSON.parse(payload) as {
          t: string;
          id?: string;
          text?: string;
          capability?: string;
        };
        if (m.t === "open") s.capability = m.capability ?? null;
        if (m.t === "say" && m.id !== undefined) {
          said.set(m.id, m.text ?? "");
          sayCount.set(m.id, (sayCount.get(m.id) ?? 0) + 1);
        }
      });
      ws.on("framereceived", ({ payload }) => {
        if (typeof payload !== "string") {
          s.audioIn++;
          return;
        }
        const m = JSON.parse(payload) as { t: string; id?: string };
        if (m.t === "ready") s.readyAt = at();
        if (m.t === "spoken" && m.id !== undefined) spoken.add(m.id);
      });
      ws.on("close", () => {
        s.closedAt = at();
      });
    });
    // Every line the surface showed, with when: a "Reconnecting" lasting
    // a few hundred ms is caught however short.
    await page.addInitScript(() => {
      const seen: { at: number; text: string }[] = [];
      (window as unknown as { __lines: typeof seen }).__lines = seen;
      const look = () => {
        for (const who of [
          "Reconnecting",
          "Voice stopped",
          "Not listening",
          "Not read aloud",
        ]) {
          if (document.body?.innerText.includes(who))
            seen.push({ at: performance.now(), text: who });
        }
      };
      new MutationObserver(look).observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    });

    await boot(page, pathUrl("/debug/exhibit/voice-mode/scripted"), {
      marker: STATE,
    });
    const state = page.locator(STATE).first();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Turn on").click();
    const ready = await waitFor(
      async () => await state.innerText(),
      (t) => t.startsWith("Session: ready · ear: listening"),
      { timeoutMs: 90_000 },
    );
    r.ok(
      "the voice and the microphone open",
      ready.ok,
      await state.innerText(),
    );

    await button("Stream slowly").click();
    // Mid-sentence: the voice has received some of a sentence's audio.
    const speaking = await waitFor(
      async () => socks.find((s) => s.capability === "speak")?.audioIn ?? 0,
      (n) => n >= 3,
      { timeoutMs: 30_000 },
    );
    r.ok("the voice speaks", speaking.ok);
    const restartAt = at();
    const res = await agentFetch(`/gateway/worktrees/${ns}/restart`, {
      method: "POST",
    });
    r.ok(
      "the backend hot-restarts",
      res.ok,
      `HTTP ${res.status} in ${at() - restartAt} ms`,
    );

    const back = await waitFor(
      async () => socks.filter((s) => s.readyAt !== null).length,
      (n) => n >= 4,
      { timeoutMs: 60_000 },
    );
    r.ok("both sessions are ready again", back.ok, `${back.value} ready`);
    for (const cap of ["speak", "transcribe"]) {
      const mine = socks.filter((s) => s.capability === cap);
      const lost = mine[0]?.closedAt ?? null;
      const again = mine[1]?.readyAt ?? null;
      console.log(
        `${cap}: link lost at ${lost} ms (restart asked at ${restartAt}), new session ready at ${again} ms — ${lost !== null && again !== null ? `${again - lost} ms after the loss` : "never"}`,
      );
    }

    // The reply said to its end: every sentence handed to the voice spoken.
    const done = await waitFor(
      async () =>
        [...said.values()].some((t) => t.startsWith("Should I"))
          ? [...said.keys()].filter((id) => !spoken.has(id)).length
          : -1,
      (n) => n === 0,
      { timeoutMs: 60_000 },
    );
    r.ok(
      "every sentence handed to the voice is spoken",
      done.ok,
      `${said.size} said, ${done.value} unspoken`,
    );
    for (const [id, text] of said)
      console.log(
        `said ${sayCount.get(id)}×${spoken.has(id) ? "" : " (never spoken)"}: ${text}`,
      );
    // Whether a sentence was cut depends on where the swap fell (the host
    // generates far ahead of playback): said, never required.
    r.note(
      [...sayCount.values()].some((n) => n > 1)
        ? "a sentence cut by the restart was said again"
        : "every sentence was wholly made before the swap: none needed saying again",
    );

    const remaining = listenMs - at();
    if (remaining > 0) await page.waitForTimeout(remaining);
    const sent = await page.locator("[data-sent-turn]").allInnerTexts();
    for (const t of sent)
      console.log(`turn sent: ${t.split("<voice-mode")[0]!.trim()}`);
    r.ok("a turn said after the restart is sent", sent.length > 0);

    const lines = await page.evaluate(
      () =>
        (window as unknown as { __lines: { at: number; text: string }[] })
          .__lines,
    );
    const shown = [...new Set(lines.map((l) => l.text))];
    r.ok(
      "the surface said Reconnecting",
      shown.includes("Reconnecting"),
      shown.join(", ") || "nothing",
    );
    r.ok(
      "the surface never turned yellow",
      !shown.some((t) => t !== "Reconnecting"),
      shown.join(", ") || "nothing",
    );
    r.ok(
      "it ends listening, the voice ready",
      (await state.innerText()).startsWith("Session: ready · ear: listening"),
      await state.innerText(),
    );
    const mic = socks.filter((s) => s.capability === "transcribe");
    console.log(
      `microphone frames sent: ${mic.map((s) => s.audioOut).join(" then ")}`,
    );
  },
  { microphone: { wav } },
);

await r.finish();
