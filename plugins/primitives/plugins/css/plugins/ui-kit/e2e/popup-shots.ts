// One open popup per state, as a picture and as boxes: for each state the
// script opens the popup by the state's steps, then writes a PNG of the
// region around it and a record of the panel (its part / rail classes, its
// padding, whether it publishes the rail) and of every box inside it,
// relative to the panel's border box.
//
// It asserts nothing: run it on two deploys (main with `--url`, then this
// build) and compare the two records with `--compare`. The first run writes
// the clip of each state beside its record; a second run given the first
// run's directory as `--clips-from` shoots the same clip, so the two PNGs of
// a state are a pair (`register_before_after`, files form).
//
// A state: `name`, `path`, `open` (steps: a selector to click, `hover:<sel>`,
// `right:<sel>`, `key:<key>`, `type:<text>`, `wait:<ms>`, `tap:<sel>`), and
// optionally `panel` (the popup's selector; default the last open
// `[data-overlay-panel]`) and `width` / `height` / `touch`.
//
// `--wear <field>`: before the measure, the panel's part / rail classes are
// replaced by the state's `<field>` (a class list in the state, e.g.
// `"before": "rail-sm rail-rows"`): the same page, the same data, another
// body. For a popup main cannot open without a write (main is read-only), or
// to show an alternative. It changes the panel's classes only: a header
// strip or a sheet's top strip keeps this build's.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/ui-kit/e2e/popup-shots.ts \
//     --states states.json --out <dir> [--clips-from <dir>] [--only a,b] [--url <deploy>]
//   ./equin run …/popup-shots.ts --compare <dirA> <dirB>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { z } from "zod";
import {
  arg,
  pathUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitForScreenReady } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  // Writes nothing by itself; a state's `type:` step types into the build under test.
  writes: false,
  run: {
    manual: ["arguments"],
    why: "Needs a list of popup states, and is read as a pair of two deploys.",
  },
} satisfies E2eScript;

const stateSchema = z.object({
  name: z.string(),
  path: z.string(),
  open: z.array(z.string()),
  panel: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  touch: z.boolean().optional(),
  wear: z.record(z.string(), z.string()).optional(),
});

const boxSchema = z.object({
  key: z.string(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});
const recordSchema = z.object({
  name: z.string(),
  classes: z.array(z.string()),
  padding: z.array(z.number()),
  publishesRail: z.boolean(),
  panel: z.object({ w: z.number(), h: z.number() }),
  clip: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  boxes: z.array(boxSchema),
});
type PopupRecord = z.infer<typeof recordSchema>;

const DEFAULT_PANEL = "[data-overlay-panel]";

function readRecord(dir: string, name: string): PopupRecord | null {
  const file = join(dir, `${name}.json`);
  if (!existsSync(file)) return null;
  return recordSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

const compareAt = process.argv.indexOf("--compare");
if (compareAt !== -1) {
  const [a, b] = [process.argv[compareAt + 1], process.argv[compareAt + 2]];
  if (a === undefined || b === undefined)
    throw new Error("popup-shots: --compare <dirA> <dirB>");
  const names = z
    .array(z.string())
    .parse(JSON.parse(readFileSync(join(a, "names.json"), "utf8")));
  for (const name of names) {
    const ra = readRecord(a, name);
    const rb = readRecord(b, name);
    if (ra === null || rb === null) {
      console.log(`\n## ${name}: missing on ${ra === null ? "A" : "B"}`);
      continue;
    }
    console.log(
      `\n## ${name}\n  A: ${ra.classes.join(" ")} pad ${ra.padding.join("/")} rail ${ra.publishesRail} panel ${ra.panel.w}x${ra.panel.h}\n  B: ${rb.classes.join(" ")} pad ${rb.padding.join("/")} rail ${rb.publishesRail} panel ${rb.panel.w}x${rb.panel.h}`,
    );
    if (ra.boxes.length !== rb.boxes.length)
      console.log(`  boxes: ${ra.boxes.length} vs ${rb.boxes.length}`);
    const byKey = new Map(rb.boxes.map((box) => [box.key, box]));
    // One line per distinct move, with how many boxes made it.
    const moves = new Map<string, { n: number; first: string }>();
    for (const box of ra.boxes) {
      const other = byKey.get(box.key);
      if (other === undefined) continue;
      const d = [
        other.x - box.x,
        other.y - box.y,
        other.w - box.w,
        other.h - box.h,
      ].map((v) => Math.round(v * 10) / 10);
      if (d.every((v) => v === 0)) continue;
      const sig = `dx ${d[0]} dy ${d[1]} dw ${d[2]} dh ${d[3]}`;
      const seen = moves.get(sig);
      if (seen) seen.n += 1;
      else moves.set(sig, { n: 1, first: box.key });
    }
    if (moves.size === 0) console.log("  no box moved");
    for (const [sig, { n, first }] of moves)
      console.log(`  ${sig}  x${n}  e.g. ${first}`);
  }
  process.exit(0);
}

const statesFile = arg("states", "");
const out = arg("out", "");
const clipsFrom = arg("clips-from", "");
const wear = arg("wear", "");
const only = arg("only", "")
  .split(",")
  .filter((n) => n !== "");
if (statesFile === "" || out === "")
  throw new Error("popup-shots: --states and --out are required");
mkdirSync(out, { recursive: true });
const states = z
  .array(stateSchema)
  .parse(JSON.parse(readFileSync(statesFile, "utf8")))
  .filter((s) => only.length === 0 || only.includes(s.name));

async function runStep(page: Page, step: string): Promise<void> {
  if (step.startsWith("key:")) await page.keyboard.press(step.slice(4));
  else if (step.startsWith("type:")) await page.keyboard.type(step.slice(5));
  else if (step.startsWith("wait:"))
    await page.waitForTimeout(Number(step.slice(5)));
  else if (step.startsWith("right:"))
    await page.locator(step.slice(6)).first().click({ button: "right" });
  else if (step.startsWith("hover:"))
    await page.locator(step.slice(6)).first().hover();
  else if (step.startsWith("tap:"))
    await page.locator(step.slice(4)).first().tap();
  else await page.locator(step).first().click();
  await page.waitForTimeout(600);
}

async function measure(
  page: Page,
  selector: string,
  worn: string | null,
): Promise<(Omit<PopupRecord, "name" | "clip"> & { rect: DOMRect }) | null> {
  return page.evaluate(
    ([sel, worn]) => {
      const panels = [...document.querySelectorAll<HTMLElement>(sel)].filter(
        (el) =>
          el.getClientRects().length > 0 && !el.hasAttribute("data-closed"),
      );
      const panel = panels.at(-1);
      if (panel === undefined) return null;
      if (worn !== null) {
        for (const c of [...panel.classList])
          if (c.startsWith("part-") || c.startsWith("rail-"))
            panel.classList.remove(c);
        panel.classList.add(...worn.split(" ").filter((c) => c !== ""));
      }
      const rect = panel.getBoundingClientRect();
      const cs = getComputedStyle(panel);
      const seen = new Map<string, number>();
      const boxes: {
        key: string;
        x: number;
        y: number;
        w: number;
        h: number;
      }[] = [];
      const walk = (el: Element, path: string) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && boxes.length < 400) {
          const own = [...el.childNodes]
            .filter((n) => n.nodeType === Node.TEXT_NODE)
            .map((n) => (n.textContent ?? "").trim())
            .join(" ")
            .slice(0, 24);
          const base = `${path}${own === "" ? "" : ` "${own}"`}`;
          const n = seen.get(base) ?? 0;
          seen.set(base, n + 1);
          boxes.push({
            key: n === 0 ? base : `${base} #${n}`,
            x: Math.round((r.left - rect.left) * 10) / 10,
            y: Math.round((r.top - rect.top) * 10) / 10,
            w: Math.round(r.width * 10) / 10,
            h: Math.round(r.height * 10) / 10,
          });
        }
        [...el.children].forEach((child, i) =>
          walk(child, `${path}/${child.tagName.toLowerCase()}[${i}]`),
        );
      };
      [...panel.children].forEach((child, i) =>
        walk(child, `${child.tagName.toLowerCase()}[${i}]`),
      );
      return {
        classes: [...panel.classList].filter(
          (c) => c.startsWith("part-") || c.startsWith("rail-"),
        ),
        padding: [
          cs.paddingTop,
          cs.paddingRight,
          cs.paddingBottom,
          cs.paddingLeft,
        ].map((v) => Number.parseFloat(v)),
        publishesRail: cs.getPropertyValue("--rail-start").trim() !== "",
        panel: {
          w: Math.round(rect.width * 10) / 10,
          h: Math.round(rect.height * 10) / 10,
        },
        boxes,
        rect,
      };
    },
    [selector, worn] as const,
  );
}

const done: string[] = [];
const failed: string[] = [];
await withBrowser(async (h) => {
  for (const state of states) {
    const { page } = await h.session({
      viewport: { width: state.width ?? 1400, height: state.height ?? 900 },
      colorScheme: "light",
      deviceScaleFactor: 2,
      ...(state.touch ? { touch: true } : {}),
    });
    try {
      await page.goto(pathUrl(state.path));
      await waitForScreenReady(page);
      await page.waitForTimeout(1200);
      for (const step of state.open) await runStep(page, step);
      const worn = wear === "" ? null : (state.wear?.[wear] ?? null);
      if (wear !== "" && worn === null)
        throw new Error(`the state has no "${wear}" to wear`);
      const m = await measure(page, state.panel ?? DEFAULT_PANEL, worn);
      if (worn !== null) {
        // The swap restarts nothing by itself; give layout one beat, then
        // read again so the record is of the settled box.
        await page.waitForTimeout(300);
      }
      if (m === null) throw new Error("no open popup");
      const settled =
        worn === null
          ? m
          : await measure(page, state.panel ?? DEFAULT_PANEL, null);
      if (settled === null) throw new Error("no open popup");
      const { rect, ...rest } = settled;
      const earlier =
        clipsFrom === "" ? null : readRecord(clipsFrom, state.name);
      const vw = state.width ?? 1400;
      const vh = state.height ?? 900;
      const x = Math.max(0, Math.floor(rect.left - 90));
      const y = Math.max(0, Math.floor(rect.top - 110));
      const clip = earlier?.clip ?? {
        x,
        y,
        width: Math.min(vw - x, Math.ceil(rect.width + 180)),
        height: Math.min(vh - y, Math.ceil(rect.height + 180)),
      };
      await page.screenshot({ path: join(out, `${state.name}.png`), clip });
      const record: PopupRecord = { name: state.name, clip, ...rest };
      writeFileSync(
        join(out, `${state.name}.json`),
        JSON.stringify(record, null, 1),
      );
      done.push(state.name);
      console.log(
        `ok ${state.name}: ${rest.classes.join(" ")} pad ${rest.padding.join("/")} rail ${rest.publishesRail}`,
      );
    } catch (err) {
      failed.push(state.name);
      console.log(
        `FAILED: ${state.name}: ${String(err instanceof Error ? err.message : err).split("\n")[0]}`,
      );
    } finally {
      await page.close();
    }
  }
});
writeFileSync(join(out, "names.json"), JSON.stringify(done));
console.log(
  `${done.length} shot, ${failed.length} failed: ${failed.join(", ")}`,
);
