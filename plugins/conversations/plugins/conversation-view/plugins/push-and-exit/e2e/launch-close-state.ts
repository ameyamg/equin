// The prompt's main button from the instant a conversation launches until its
// exit decision settles, against this checkout's build: launch an idle agent (no
// prompt, so no held launch turn shows Stop and hides the decision), open its
// pane at once, and sample the button's label until it settles.
//
// Pins the 2026-12-09 regression (research/2026-12-09-global-attempt-files-ready.md):
// opened before the spawn wrote the checkout's files, the edited-files read
// answered "worktree unavailable" for good and the button sat on
// "Close (state unknown)". It must instead wait (the neutral Close) and settle
// on the real decision without reopening the pane. Closes the conversation it
// launched.
//
// Usage: ./equin run plugins/conversations/plugins/conversation-view/plugins/push-and-exit/e2e/launch-close-state.ts
import {
  boot,
  openDeployDb,
  pageFetch,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["external-effects", "timing"],
    why: "Launches a real agent (a Claude Code session and a worktree checkout) and samples a race against its spawn.",
  },
} satisfies E2eScript;

/** Every label the button can wear (push-and-exit-button.tsx `LABELS`). */
const LABELS = [
  "Restore",
  "Send",
  "Queue",
  "Stop",
  "Go",
  "Push & Close",
  "Close",
  "Close (state unknown)",
  "Drop & Close",
] as const;
const UNKNOWN = "Close (state unknown)";
/** What a fresh, clean, unpushed worktree settles on. */
const SETTLED = "Drop & Close";
const SAMPLE_MS = 100;
const SETTLE_BUDGET_MS = 90_000;

const r = report("push-and-exit: the button from launch to a settled decision");

await withBrowser(async (h) => {
  const { page } = await h.session();
  await boot(page, pathUrl("/agents"));

  const res = await pageFetch(page, "/api/conversations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      launchedFrom: "conversations.conversation-view.push-and-exit",
      model: "haiku",
    }),
  });
  const created = (await res.json()) as { id?: string };
  if (!res.ok || typeof created.id !== "string") {
    r.fail("launched an idle conversation", JSON.stringify(created));
    await r.finish();
    return;
  }
  const id = created.id;
  console.log(`launched ${id}`);
  const t0 = Date.now();
  await page.goto(pathUrl(`/agents/c/${id}`));

  // Each distinct label in order, with when it first showed and whether the
  // button was clickable then.
  const seen: { label: string; atMs: number; disabled: boolean }[] = [];
  let last = "";
  // The attempt's `files_pending` as the database holds it, beside the label:
  // when the button may read the checkout is when this flips.
  const db = openDeployDb();
  let lastPending: boolean | null | undefined;
  while (Date.now() - t0 < SETTLE_BUDGET_MS) {
    const [row] = await db.query<{ files_pending: boolean }>(
      `SELECT a.files_pending FROM attempts a JOIN conversations c ON c.attempt_id = a.id WHERE c.id = $1`,
      [id],
    );
    const pending = row?.files_pending ?? null;
    if (pending !== lastPending) {
      console.log(`+${Date.now() - t0} ms  files_pending=${pending}`);
      lastPending = pending;
    }
    // The prompt's main button wears its label as text too (ActionLabel);
    // an icon-only "Close" elsewhere (a toast, a panel) does not.
    const now = await page.evaluate((labels: readonly string[]) => {
      for (const b of document.querySelectorAll("button[aria-label]")) {
        const label = b.getAttribute("aria-label") ?? "";
        if (labels.includes(label) && b.textContent?.trim() === label)
          return { label, disabled: (b as HTMLButtonElement).disabled };
      }
      return null;
    }, LABELS);
    const label = now ? `${now.label}` : "(none)";
    if (label !== last) {
      seen.push({
        label,
        atMs: Date.now() - t0,
        disabled: now?.disabled ?? true,
      });
      console.log(
        `+${Date.now() - t0} ms  ${label}${now?.disabled ? " (disabled)" : ""}`,
      );
      last = label;
    }
    if (label === SETTLED && now && !now.disabled) break;
    await page.waitForTimeout(SAMPLE_MS);
  }

  await db.close();
  r.ok(
    `never showed "${UNKNOWN}"`,
    !seen.some((s) => s.label === UNKNOWN),
    JSON.stringify(seen),
  );
  r.ok(
    `settled on "${SETTLED}" without reopening the pane`,
    last === SETTLED,
    JSON.stringify(seen),
  );

  const close = await pageFetch(page, `/api/conversations/${id}/close`, {
    method: "POST",
  });
  r.ok("closed the launched conversation", close.ok, await close.text());
  await r.finish();
});
