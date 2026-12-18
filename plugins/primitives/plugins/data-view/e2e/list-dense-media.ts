// Measures the list's dense media row against the mock it was made for (the
// Jukebox mock's song row, proto-1792801597-cohp0r `.song`: a 72 × 40.5
// thumbnail, 5 × 8px padding, a 14px gap between every column — 50.5px
// tall). The `data-view/list-dense-media` exhibit draws the same rows in
// those theme values twice: the default two-line row (the trailing tags and
// date one column, taller than the thumbnail) and `stackedTrailing:
// "slots"` (the trailing fields in aligned slots on one line).
//
//   ./equin run plugins/primitives/plugins/data-view/e2e/list-dense-media.ts
//
// Checks, on the "slots" list: every row is 50.5px, its thumbnail 72 × 40.5
// at 5px / 8px from the row's corner, its title and artist stacked, the text
// 14px after the thumbnail, the tags and date on one line centred on the
// row, the tags starting at one x down the list (aligned slots). On the
// default list: the rows are taller (what the option exists for).
import {
  boot,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  // An exhibit: fixture rows, the same on every build.
  run: "auto",
} satisfies E2eScript;

const PATH = "/debug/exhibit-stage/data-view/list-dense-media;width=960";
const ROW = "[data-exhibit-list] [data-row-key]";

interface RowGeometry {
  h: number;
  padTop: number;
  padLeft: number;
  thumbW: number;
  thumbH: number;
  textGap: number;
  titleY: number;
  subtitleY: number | null;
  tagsX: number | null;
  tagsMidY: number | null;
  dateMidY: number | null;
  rowMidY: number;
}

const near = (a: number, b: number, tol = 0.6): boolean =>
  Math.abs(a - b) <= tol;

await withBrowser(async (h) => {
  const r = report("A list's dense media row reaches the mock's metrics");
  const { page, captured } = await h.session({
    viewport: { width: 1280, height: 900 },
  });
  await boot(page, pathUrl(PATH), { marker: ROW, settleMs: 1000 });
  const measured = await page.evaluate((ROW) => {
    const out: Record<string, RowGeometry[]> = { column: [], slots: [] };
    // A row's key is stamped on its wrapper (the live-row scope) and on the
    // `Row` itself: measure the innermost one, the drawn row.
    const rows = [...document.querySelectorAll<HTMLElement>(ROW)].filter(
      (el) => el.querySelector("[data-row-key]") === null,
    );
    for (const row of rows) {
      const list = row.closest<HTMLElement>("[data-exhibit-list]")!.dataset
        .exhibitList!;
      const b = row.getBoundingClientRect();
      const thumb = row
        .querySelector<HTMLElement>(".size-cover-thumb")!
        .getBoundingClientRect();
      const body = row.querySelector<HTMLElement>("[data-list-body]")!;
      const lines = [...body.children].map((c) => c.getBoundingClientRect());
      const slot = (id: string) =>
        row.querySelector<HTMLElement>(`[data-list-slot="${id}"]`);
      const tags = slot("tags")?.getBoundingClientRect() ?? null;
      const date = slot("savedAt")?.getBoundingClientRect() ?? null;
      out[list]!.push({
        h: b.height,
        padTop: thumb.top - b.top,
        padLeft: thumb.left - b.left,
        thumbW: thumb.width,
        thumbH: thumb.height,
        textGap: body.getBoundingClientRect().left - thumb.right,
        titleY: lines[0]!.top - b.top,
        subtitleY: lines[1] ? lines[1].top - b.top : null,
        tagsX: tags ? tags.left - b.left : null,
        tagsMidY: tags ? (tags.top + tags.bottom) / 2 - b.top : null,
        dateMidY: date ? (date.top + date.bottom) / 2 - b.top : null,
        rowMidY: b.height / 2,
      });
    }
    return out;
  }, ROW);

  const slots = measured.slots!;
  const column = measured.column!;
  console.log(JSON.stringify(measured, null, 2));
  r.ok(
    "both lists drew their 5 rows",
    slots.length === 5 && column.length === 5,
    `${slots.length} / ${column.length}`,
  );
  r.ok(
    "slots: every row is the mock's 50.5px",
    slots.every((g) => near(g.h, 50.5)),
    slots.map((g) => g.h).join(", "),
  );
  r.ok(
    "slots: the thumbnail is 72 × 40.5 at 5px / 8px from the row's corner",
    slots.every(
      (g) =>
        near(g.thumbW, 72) &&
        near(g.thumbH, 40.5) &&
        near(g.padTop, 5) &&
        near(g.padLeft, 8),
    ),
    JSON.stringify(slots[0]),
  );
  r.ok(
    "slots: the text starts 14px after the thumbnail",
    slots.every((g) => near(g.textGap, 14)),
    slots.map((g) => g.textGap).join(", "),
  );
  r.ok(
    "slots: the artist is a second line under the title",
    slots.every((g) => g.subtitleY !== null && g.subtitleY > g.titleY),
  );
  r.ok(
    "slots: the tags and the date sit on one line, centred on the row",
    slots.every(
      (g) =>
        g.tagsMidY !== null &&
        g.dateMidY !== null &&
        near(g.tagsMidY, g.dateMidY, 1) &&
        near(g.tagsMidY, g.rowMidY, 1.5),
    ),
    JSON.stringify(slots.map((g) => [g.tagsMidY, g.dateMidY, g.rowMidY])),
  );
  r.ok(
    "slots: the tags start at one x down the list (aligned slots)",
    slots.every((g) => g.tagsX !== null && near(g.tagsX, slots[0]!.tagsX!)),
    slots.map((g) => g.tagsX).join(", "),
  );
  r.ok(
    "column (the default): the stacked trailing column makes rows taller",
    column.every((g) => g.h > 50.5 + 1),
    column.map((g) => g.h).join(", "),
  );
  const errors = [
    ...captured.pageErrors,
    ...captured.consoleErrors.filter((e) => !/Failed to load resource/.test(e)),
  ];
  r.ok("no page errors", errors.length === 0, errors.join("\n"));
});
