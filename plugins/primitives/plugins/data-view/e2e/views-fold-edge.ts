// Verifies that the DataView toolbar's views strip settles at the edge where
// it folds into its chip (report-1796430664-d5vkzl, report-1796387248-81y2tz):
// the room it is judged against reads the same whichever form is drawn, so
// no width makes it fold, unfold and fold again.
//
// On the demo's Decisions page (four views), the row is narrowed 1px at a
// time to the width where the strip folds; then, around that width, the
// row's inset is grown in 0.05px steps (the sub-pixel geometry a visitor's
// fonts give it) and at each step the strip must hold one form for 6 frames
// with no page error. Before the fix (offsetWidth sums, each box rounded on
// its own) the strip flipped every pass at an inset of 0.6px and
// after-layout's loop guard threw, frame after frame.
//
//   ./equin build --composition website
//   ./equin run plugins/primitives/plugins/data-view/e2e/views-fold-edge.ts --composition website
import {
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: { composition: "website" },
  writes: false,
  run: "auto",
} satisfies E2eScript;

await withBrowser(async (h) => {
  const r = report("DataView views strip at its fold edge");
  const { page } = await h.session({
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
  });
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(pathUrl("/demo/at/agents/decisions"));
  await page.locator('[data-part="dv.views-pill"]').first().waitFor();
  await page.waitForTimeout(1500);

  // The widest body width at which the strip is folded.
  const edge = await page.evaluate(async () => {
    const frames = (n: number) =>
      new Promise<void>((res) => {
        const step = (left: number) =>
          left === 0 ? res() : requestAnimationFrame(() => step(left - 1));
        step(n);
      });
    const folded = () =>
      document.querySelector(
        '[data-part="dv.views-pill"] [aria-hidden="true"][inert]',
      ) !== null;
    for (let w = 1440; w >= 600; w -= 1) {
      document.body.style.width = `${w}px`;
      await frames(2);
      if (folded()) return w;
    }
    return null;
  });
  r.ok("the strip folds somewhere above 600px", edge !== null, `${edge}`);
  if (edge === null) return;

  const flips = await page.evaluate(async (edge) => {
    const frames = (n: number) =>
      new Promise<void>((res) => {
        const step = (left: number) =>
          left === 0 ? res() : requestAnimationFrame(() => step(left - 1));
        step(n);
      });
    const pill = document.querySelector<HTMLElement>(
      '[data-part="dv.views-pill"]',
    )!;
    const row = pill.closest<HTMLElement>(".region-line.gap-toolbar")!;
    const folded = () =>
      pill.querySelector('[aria-hidden="true"][inert]') !== null;
    // The sub-pixel step is added to the row's own inset (its owed-inset
    // padding), so the edge found above stays where it is.
    const base = parseFloat(getComputedStyle(row).paddingLeft) || 0;
    const unsteady: string[] = [];
    for (const w of [edge - 1, edge, edge + 1]) {
      for (let pad = 0; pad < 1; pad += 0.05) {
        document.body.style.width = `${w + 2}px`;
        row.style.paddingLeft = `${base}px`;
        await frames(2);
        document.body.style.width = `${w}px`;
        row.style.paddingLeft = `${base + pad}px`;
        await frames(3);
        const seen = new Set<boolean>();
        for (let i = 0; i < 6; i++) {
          seen.add(folded());
          await frames(1);
        }
        if (seen.size > 1) unsteady.push(`${w}px + ${pad.toFixed(2)}px`);
      }
    }
    row.style.paddingLeft = "";
    document.body.style.width = "";
    return unsteady;
  }, edge);
  r.ok(
    "the strip holds one form at every sub-pixel width around the edge",
    flips.length === 0,
    flips.join(", "),
  );
  r.ok(
    "no page error (after-layout's loop guard) while sweeping",
    errors.length === 0,
    errors.slice(0, 3).join(" | "),
  );
});
