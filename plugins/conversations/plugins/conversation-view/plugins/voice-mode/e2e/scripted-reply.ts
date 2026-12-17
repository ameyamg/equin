/**
 * Voice mode says a streamed reply sentence by sentence — never the reply on
 * screen when it turned on, never code or a table, each sentence once.
 *
 * Drives the `voice-mode/scripted` exhibit (a scripted partial message, no
 * agent) with the speech host STUBBED: the page's speak socket
 * (`/ws/media/speech`, a per-tab one-shot socket, so `routeWebSocket` sees
 * it) is answered here — `warming`, `ready`, and for each `say` a
 * `started`, 80 ms of silence and `spoken`. Every `say` is recorded and
 * compared with what the reply should say.
 *
 * Needs the voice set up on this machine (the exhibit's setup reads the real
 * dependency states); the host itself is never started.
 *
 * Usage:
 *   ./equin run plugins/conversations/plugins/conversation-view/plugins/voice-mode/e2e/scripted-reply.ts [--headed]
 */

import {
  boot,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: "auto",
} satisfies E2eScript;

const r = report("voice mode · a streamed reply is said sentence by sentence");

/** The exhibit's state line ("Session: … · setup: …"), its marker. */
const STATE = "text=/^Session: /";
const SAMPLE_RATE = 24_000;
/** 80 ms of mono s16le silence: one frame, as the host sends. */
const FRAME = Buffer.alloc((SAMPLE_RATE / 1000) * 80 * 2);

const EXPECTED = [
  "Sure, I looked at the build.",
  "It failed on the type check.",
  "The fix is one line.",
  "Should I push it?",
];

await withBrowser(async ({ session }) => {
  const { page } = await session({ viewport: { width: 1000, height: 900 } });

  const says: string[] = [];
  let opens = 0;
  await page.routeWebSocket(/\/ws\/media\/speech/, (ws) => {
    ws.onMessage((message) => {
      if (typeof message !== "string") return;
      const m = JSON.parse(message) as {
        t: string;
        id?: string;
        text?: string;
        capability?: string;
      };
      if (m.t === "open") {
        opens += 1;
        ws.send(JSON.stringify({ t: "warming" }));
        ws.send(JSON.stringify({ t: "ready", sampleRate: SAMPLE_RATE }));
      } else if (m.t === "say" && m.id !== undefined && m.text !== undefined) {
        says.push(m.text);
        ws.send(JSON.stringify({ t: "started", id: m.id }));
        ws.send(FRAME);
        ws.send(JSON.stringify({ t: "spoken", id: m.id }));
      } else if (m.t === "stop") {
        ws.send(JSON.stringify({ t: "stopped" }));
      } else if (m.t === "finish") {
        ws.send(JSON.stringify({ t: "done" }));
      }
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
    async () => (await state.innerText()).startsWith("Session: ready"),
    (v) => v,
    { timeoutMs: 15_000 },
  );
  r.ok(
    "the voice opens (setup ready, session ready)",
    ready.ok,
    await state.innerText(),
  );
  r.eq("one speak session opened", opens, 1);

  await button("Stream a reply").click();
  const settled = await waitFor(
    async () => says.length,
    (n) => n >= EXPECTED.length,
    { timeoutMs: 15_000 },
  );
  // Let a late duplicate show, if any.
  await page.waitForTimeout(1000);
  r.ok("every sentence reached the voice", settled.ok, says.join(" | "));
  r.eq("the sentences said, in order, once each", says, EXPECTED);
  r.ok(
    "the reply on screen at turn-on was never said",
    !says.some((s) => s.includes("already on screen")),
    says.join(" | "),
  );
  r.ok(
    "no code or table was said",
    !says.some((s) => /never|\|/.test(s)),
    says.join(" | "),
  );
});

await r.finish();
