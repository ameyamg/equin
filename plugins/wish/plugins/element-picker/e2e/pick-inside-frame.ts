// E2E verification: the element picker picks INSIDE a prototype's content
// frame (research/2026-12-15-global-element-picker-inside-frames.md).
//
// A fixture prototype (a choice option, a color option, a declared scene and a
// few buttons, laid out at the desktop viewport so the canvas draws it scaled)
// is minted into the prototypes dir for the run — removed after it, pass or
// fail — and opened in this deploy's canvas. Then, with the picker armed from
// the action bar:
//
// 1. hovering "Next slide" inside the frame draws the highlight over the
//    button's on-screen box (through the canvas's CSS scale), labelled with it;
// 2. clicking it puts a `<ui-context>` in the Wish draft whose outer selector
//    is the iframe and whose `<in-frame>` names the prototype under every
//    option's shown value, the element's selector inside the document and
//    `button — Next slide`;
// 3. once the prototype moved itself to its declared scene (`#second`, by its
//    own button, picker disarmed), a new pick names that scene;
// 4. Escape with the pointer in the frame disarms the picker;
// 5. a ⌘-click (Ctrl elsewhere) inside the frame reaches the prototype and
//    the picker stays armed;
// 6. Escape with the KEYBOARD inside the frame (focused by that ⌘-click)
//    disarms it too — the frame reports the cancel.
//
// The shared picks are never touched (no option is picked): the fixture shows
// its defaults, which the reference spells.
//
//   ./equin run plugins/wish/plugins/element-picker/e2e/pick-inside-frame.ts [--headed]
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Frame, Locator, Page } from "playwright";
import {
  report,
  snap,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import { prototypesDir } from "@plugins/apps/plugins/prototypes/data-dirs";
import { protoIdKind } from "@plugins/apps/plugins/prototypes/plugins/files/core";
import {
  openCanvas,
  screen,
} from "@plugins/apps/plugins/prototypes/plugins/canvas/e2e";

export const e2e = {
  kind: "test",
  target: "build",
  // Each pick lands in this deploy's kept Wish draft.
  writes: true,
  run: {
    manual: ["stateful"],
    why: "Mints a fixture prototype into the prototypes dir every worktree shares, for the run.",
  },
} satisfies E2eScript;

const OUT = "/tmp/pick-inside-frame";
const r = report("element-picker: pick inside a prototype's content frame");

const id = protoIdKind.mint();
const folder = join(prototypesDir.path, id);

// Declared accent first, then pane: the reference spells every option in
// declaration order.
// A default colour reads as its suggestion name, as the option picker shows it.
const EXPECTED_DOCUMENT = `${id}?accent=violet&pane=flush`;

const FIXTURE = `<!doctype html>
<html lang="en" data-pane="flush" style="--accent: #7c5cff">
<head>
<meta charset="utf-8">
<title>Picker in frame fixture</title>
<meta name="prototype-viewport" content="desktop" />
<meta name="prototype-option" content="accent: color violet=#7c5cff | azure=#3b82f6" />
<meta name="prototype-option" content="pane: flush | floating" />
<meta name="prototype-scene" content="#second" data-name="second" data-title="Second slide" />
<style>
  html, body { margin: 0; height: 100%; font: 16px system-ui, sans-serif; }
  main { box-sizing: border-box; height: 100%; padding: 240px 320px; }
  :root[data-pane="floating"] main { background: #f4f4f5; }
  h1 { margin: 0 0 48px; color: var(--accent); }
  .row { display: flex; gap: 32px; }
  button { font-size: 28px; padding: 16px 32px; }
</style>
</head>
<body>
<main>
  <h1 id="slide">First slide</h1>
  <div class="row">
    <button type="button" id="next">Next slide</button>
    <button type="button" id="go-second">Go to second</button>
    <button type="button" id="mark">Mark</button>
  </div>
</main>
<script>
  const slide = document.getElementById("slide");
  const show = () => { slide.textContent = location.hash === "#second" ? "Second slide" : "First slide"; };
  show();
  window.addEventListener("hashchange", show);
  document.getElementById("go-second").addEventListener("click", () => { location.hash = "#second"; });
  let marks = 0;
  document.getElementById("mark").addEventListener("click", () => {
    marks += 1;
    document.documentElement.dataset.marked = String(marks);
  });
</script>
</body>
</html>
`;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && err.name === "TimeoutError";
}

/** Whether `wait` settles before its own timeout (any other error is thrown). */
async function settles(wait: Promise<unknown>): Promise<boolean> {
  try {
    await wait;
    return true;
  } catch (err) {
    if (isTimeout(err)) return false;
    throw err;
  }
}

/** Every `<ui-context>` tag held by a rich editor on the page, read off the
 *  Lexical state (a chip shows a label; the tag is the node's own field). */
async function draftTokens(page: Page): Promise<string[]> {
  return page.locator('[contenteditable="true"]').evaluateAll((els) => {
    const out: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") {
        const m = v.match(/<ui-context[\s\S]*?<\/ui-context>/g);
        if (m) out.push(...m);
      } else if (Array.isArray(v)) {
        for (const x of v) walk(x);
      } else if (v && typeof v === "object") {
        for (const x of Object.values(v)) walk(x);
      }
    };
    for (const el of els) {
      const editor = (
        el as unknown as {
          __lexicalEditor?: { getEditorState(): { toJSON(): unknown } };
        }
      ).__lexicalEditor;
      if (editor) walk(editor.getEditorState().toJSON());
    }
    return out;
  });
}

/** The first draft token `match` accepts, once one is there (10 s). */
async function waitForToken(
  page: Page,
  match: (tag: string) => boolean,
): Promise<string | null> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const hit = (await draftTokens(page)).find(match);
    if (hit) return hit;
    await page.waitForTimeout(200);
  }
  return null;
}

const OPEN_TAG_RE = /^<ui-context(?:\s+[\w-]+="[^"]*")*\s*>/;
const IN_FRAME_RE =
  /<in-frame((?:\s+[\w-]+="[^"]*")*)\s*>\s*<picked-content>([^<]*)<\/picked-content>\s*<\/in-frame>/;
const attrOf = (attrs: string, k: string): string | undefined =>
  new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(attrs)?.[1];

interface ParsedToken {
  outerSelector: string | undefined;
  document: string | undefined;
  fragment: string | undefined;
  selector: string | undefined;
  element: string | undefined;
}

function parseToken(tag: string): ParsedToken {
  const open = OPEN_TAG_RE.exec(tag)?.[0] ?? "";
  const inner = IN_FRAME_RE.exec(tag);
  const attrs = inner?.[1] ?? "";
  return {
    outerSelector: attrOf(open, "selector"),
    document: attrOf(attrs, "document"),
    fragment: attrOf(attrs, "fragment"),
    selector: attrOf(attrs, "selector"),
    element: inner?.[2]?.trim(),
  };
}

async function main(): Promise<void> {
  // Built out of sight, renamed in whole: the files watcher sees one change,
  // so the canvas loads the document once.
  const staging = join(prototypesDir.path, `.${id}.staging`);
  mkdirSync(staging, { recursive: false });
  writeFileSync(join(staging, "index.html"), FIXTURE);
  renameSync(staging, folder);
  r.note(`fixture prototype ${id} at ${folder}`);

  await withBrowser(async (h) => {
    const { page } = await h.session();
    await openCanvas(page, id);

    // The frame on screen (never one loading behind it), once its document
    // registered as pickable over its channel.
    const iframe: Locator = screen(page, "A").locator(
      "iframe:not([aria-hidden])",
    );
    const registered = await settles(
      screen(page, "A")
        .locator("iframe[data-ui-pickable-frame]:not([aria-hidden])")
        .waitFor({ state: "attached", timeout: 30_000 }),
    );
    r.ok("the canvas frame registers as pickable", registered);
    if (!registered) return;

    const contentFrame = async (): Promise<Frame> => {
      const handle = await iframe.elementHandle();
      const frame = handle ? await handle.contentFrame() : null;
      if (!frame) throw new Error("frame A has no content frame");
      return frame;
    };
    let frame = await contentFrame();
    await frame.locator("#next").waitFor({ state: "visible", timeout: 30_000 });

    // The frame's CSS scale, and an element's box on THIS page's screen.
    const frameBox = () =>
      iframe.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return {
          left: b.left,
          top: b.top,
          width: b.width,
          height: b.height,
          offsetWidth: (el as HTMLElement).offsetWidth,
          offsetHeight: (el as HTMLElement).offsetHeight,
          clientLeft: el.clientLeft,
          clientTop: el.clientTop,
        };
      });
    const onScreen = async (selector: string): Promise<Box> => {
      const inner = await frame.locator(selector).evaluate((el) => {
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, width: b.width, height: b.height };
      });
      const f = await frameBox();
      const sx = f.width / f.offsetWidth;
      const sy = f.height / f.offsetHeight;
      return {
        x: f.left + (f.clientLeft + inner.x) * sx,
        y: f.top + (f.clientTop + inner.y) * sy,
        width: inner.width * sx,
        height: inner.height * sy,
      };
    };
    const center = (b: Box) => ({
      x: b.x + b.width / 2,
      y: b.y + b.height / 2,
    });

    const f0 = await frameBox();
    const scale = f0.width / f0.offsetWidth;
    r.note(
      `frame A: ${f0.offsetWidth}x${f0.offsetHeight} logical, drawn at scale ${scale.toFixed(3)}`,
    );
    r.ok(
      "the canvas draws the frame scaled (so the mapping is exercised)",
      Math.abs(scale - 1) > 0.01,
      `scale ${scale.toFixed(3)}`,
    );

    const overlay = page.locator("[data-element-picker]").first();
    const highlight = overlay.locator(".border-primary").first();
    const bar = page.locator('[data-source*="floating-action"]').first();
    const arm = async (): Promise<void> => {
      await page
        .getByRole("button", { name: "Wish" })
        .first()
        .waitFor({ state: "attached", timeout: 30_000 });
      if (await bar.isVisible()) await bar.hover();
      const picker = page
        .getByRole("button", { name: "Pick UI element" })
        .first();
      await picker.waitFor({ state: "visible", timeout: 10_000 });
      await picker.click();
      await overlay.waitFor({ state: "attached", timeout: 10_000 });
    };
    /** Move onto `at` inside the frame until the highlight names `label`
     *  (the frame's pick session starts over its channel after arming, so
     *  the first moves may land before it listens). */
    const hoverUntil = async (
      at: { x: number; y: number },
      label: string,
    ): Promise<boolean> => {
      const deadline = Date.now() + 8_000;
      let jiggle = 0;
      while (Date.now() < deadline) {
        jiggle = jiggle === 0 ? 1 : 0;
        await page.mouse.move(at.x + jiggle, at.y);
        await page.waitForTimeout(150);
        if ((await overlay.innerText()).includes(label)) return true;
      }
      return false;
    };

    // ── 1. Hover inside the frame ───────────────────────────────────────
    await arm();
    let next = await onScreen("#next");
    const hovered = await hoverUntil(center(next), "Next slide");
    await snap(page, OUT, "hover");
    const label = (await overlay.innerText()).replace(/\s+/g, " ").trim();
    r.ok(
      "hover inside the frame labels the highlight with the button",
      hovered,
      `label=${JSON.stringify(label)}`,
    );
    const drawn = await highlight.boundingBox();
    const off = drawn
      ? Math.max(
          Math.abs(drawn.x - next.x),
          Math.abs(drawn.y - next.y),
          Math.abs(drawn.width - next.width),
          Math.abs(drawn.height - next.height),
        )
      : Infinity;
    r.ok(
      "the highlight box covers the button's on-screen box (±2px)",
      off <= 2,
      `drawn=${JSON.stringify(drawn)} expected=${JSON.stringify(next)}`,
    );

    // ── 2. Click picks it ───────────────────────────────────────────────
    const before = new Set(await draftTokens(page));
    await page.mouse.click(center(next).x, center(next).y);
    const first = await waitForToken(
      page,
      (t) => !before.has(t) && t.includes(`document="${id}`),
    );
    await snap(page, OUT, "picked");
    r.ok(
      "the pick put a <ui-context> with <in-frame> in the draft",
      first !== null,
    );
    if (first) {
      r.note(`token: ${first}`);
      const t = parseToken(first);
      r.eq(
        "<in-frame> document (every option, declared order)",
        t.document,
        EXPECTED_DOCUMENT,
      );
      r.eq("no fragment off a declared scene", t.fragment, undefined);
      r.ok(
        "<in-frame> element names the button",
        t.element?.includes("button — Next slide") === true,
        `element=${JSON.stringify(t.element)}`,
      );
      const resolves = t.selector
        ? await frame.evaluate(
            (sel) => document.querySelector(sel)?.id ?? null,
            t.selector,
          )
        : null;
      r.ok(
        "<in-frame> selector resolves to the button inside the document",
        resolves === "next",
        `selector=${JSON.stringify(t.selector)} → ${JSON.stringify(resolves)}`,
      );
      r.ok(
        "the outer selector is the iframe",
        /(^|>)iframe(:nth-of-type\(\d+\))?$/.test(t.outerSelector ?? ""),
        `selector=${JSON.stringify(t.outerSelector)}`,
      );
    }
    r.ok(
      "the picker disarmed after the pick",
      await settles(overlay.waitFor({ state: "detached", timeout: 5_000 })),
    );

    // ── 3. The prototype moves itself to its scene; a pick names it ─────
    // Close the Wish popover (focus is in its editor) so nothing covers the
    // frame, then press the prototype's own button with the picker disarmed.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    frame = await contentFrame();
    const go = center(await onScreen("#go-second"));
    await page.mouse.click(go.x, go.y);
    const onScene = await settles(
      frame.waitForFunction(() => location.hash === "#second", undefined, {
        timeout: 5_000,
      }),
    );
    r.ok("the prototype's own button moved it to #second", onScene);
    await arm();
    next = await onScreen("#next");
    await hoverUntil(center(next), "Next slide");
    const beforeScene = new Set(await draftTokens(page));
    await page.mouse.click(center(next).x, center(next).y);
    const second = await waitForToken(
      page,
      (t) => !beforeScene.has(t) && t.includes(`document="${id}`),
    );
    if (second) r.note(`token: ${second}`);
    r.eq(
      "a pick on the scene names it in the reference",
      second ? parseToken(second).document : null,
      `${EXPECTED_DOCUMENT}#second`,
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);

    // ── 4. Escape with the pointer in the frame ─────────────────────────
    await arm();
    next = await onScreen("#next");
    await hoverUntil(center(next), "Next slide");
    await page.keyboard.press("Escape");
    r.ok(
      "Escape with the pointer inside the frame disarms the picker",
      await settles(overlay.waitFor({ state: "detached", timeout: 5_000 })),
    );

    // ── 5. ⌘-click passes through to the prototype ──────────────────────
    await arm();
    const mark = center(await onScreen("#mark"));
    await hoverUntil(mark, "Mark");
    const tokensBeforeMod = (await draftTokens(page)).length;
    await page.keyboard.down("ControlOrMeta");
    await page.mouse.click(mark.x, mark.y);
    await page.keyboard.up("ControlOrMeta");
    const marked = await settles(
      frame.waitForFunction(
        () => document.documentElement.dataset.marked === "1",
        undefined,
        { timeout: 5_000 },
      ),
    );
    r.ok("⌘-click inside the frame reaches the prototype", marked);
    await page.waitForTimeout(300);
    r.ok("the picker stays armed after the ⌘-click", await overlay.isVisible());
    r.eq(
      "the ⌘-click picked nothing",
      (await draftTokens(page)).length,
      tokensBeforeMod,
    );

    // ── 6. Escape with the keyboard inside the frame ────────────────────
    const focusInFrame = await page.evaluate(
      () => document.activeElement?.tagName === "IFRAME",
    );
    r.ok(
      "the ⌘-click put the keyboard inside the frame",
      focusInFrame,
      "document.activeElement is the iframe",
    );
    await page.keyboard.press("Escape");
    r.ok(
      "Escape inside the frame disarms the picker",
      await settles(overlay.waitFor({ state: "detached", timeout: 5_000 })),
    );
    await snap(page, OUT, "end");
  });
}

try {
  await main();
} finally {
  rmSync(folder, { recursive: true, force: true });
  rmSync(join(prototypesDir.path, "_history", `${id}.git`), {
    recursive: true,
    force: true,
  });
}
await r.finish();
