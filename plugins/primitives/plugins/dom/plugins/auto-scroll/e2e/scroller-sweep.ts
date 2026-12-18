/**
 * Every vertical scroller of every app: owned by the scroll owner, declared
 * unowned, or neither — and no app throws for it.
 *
 * Why: the owner became the default app by app (task 11, stage 2d: a
 * provider at each app's root), then for every vertical `<Scroll>`. A
 * scroller the owner cannot serve throws at attach (a grid scroller, a
 * declared one, a compensator on an owned scroller), so each app is opened
 * and its errors read; and a vertical scroller that neither the owner owns
 * nor anything declares (`data-scroll-unowned`) is listed — a raw
 * `overflow: auto` box no `<Scroll>` draws (the reader scrolling one reports
 * an `UnownedScrollerError`; this lists it before anyone scrolls).
 *
 * For each app's root path: the page's errors (any error fails), then every
 * element whose `overflow-y` scrolls, in the document and in open shadow
 * roots, as owned / declared / neither (`--strict 1`: neither fails). A box
 * counts when it is a `data-scroller` or overflows vertically (a sideways
 * scroller or clip computes `overflow-y: auto` too); form controls are
 * the browser's own. A resource that failed to load is listed, not failed.
 *
 *   ./equin run plugins/primitives/plugins/dom/plugins/auto-scroll/e2e/scroller-sweep.ts \
 *     [--paths /mail,/pages] [--strict 1] [--drive 1]
 */
import {
  arg,
  boot,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import type { Page } from "playwright";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["accounts"],
    why: "Opens every app on this build's own data and sign-ins: an app with no account (Mail, Places) shows other scrollers and logs its own errors, so the verdict depends on the checkout's accounts.",
  },
} satisfies E2eScript;

/** Every app's root, and the companions' pages. */
const ALL_PATHS = [
  "/home",
  "/agents",
  "/pages",
  "/mail",
  "/files",
  "/places",
  "/events",
  "/sonata",
  "/flashcards",
  "/images",
  "/jukebox",
  "/chord",
  "/isle",
  "/keyboard-party",
  "/browser",
  "/prototypes",
  "/plugins",
  "/projects",
  "/deploy",
  "/settings",
  "/debug",
  "/about",
  "/about/story",
  "/about/demo",
  "/about/foundations",
  "/home/menu-bar",
  "/home/browser-extension",
];

const paths = arg("paths")?.split(",") ?? ALL_PATHS;
const strict = arg("strict") === "1";
const drive = arg("drive") === "1";

/** The tallest owned scroller with room to scroll, marked `__sweepMain`. */
async function markMain(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const all = [
      ...document.querySelectorAll<HTMLElement>("[data-scroll-owned]"),
    ]
      .filter((el) => el.scrollHeight > el.clientHeight + 200)
      .sort((a, b) => b.clientHeight - a.clientHeight);
    document
      .querySelector("[data-sweep-main]")
      ?.removeAttribute("data-sweep-main");
    all[0]?.setAttribute("data-sweep-main", "");
    return all[0] !== undefined;
  });
}

const mainTop = (page: Page) =>
  page.evaluate(
    () => document.querySelector<HTMLElement>("[data-sweep-main]")!.scrollTop,
  );

/**
 * The app's main owned scroller, driven as a reader would: three wheel
 * notches down, a reload (the offset must come back, `--drive 1`), one more
 * notch (it must move the scroller). An app with nothing that scrolls says so.
 */
async function driveMain(page: Page, path: string): Promise<void> {
  if (!(await markMain(page))) {
    r.ok(`${path}: drive — nothing owned scrolls here`, true);
    return;
  }
  const box = await page.locator("[data-sweep-main]").boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1000);
  const before = await mainTop(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  if (!(await markMain(page))) {
    r.ok(`${path}: drive — the scroller is back after the reload`, false);
    return;
  }
  const after = await mainTop(page);
  r.ok(
    `${path}: drive — the reload keeps the offset`,
    before > 0 && Math.abs(after - before) <= 2,
    `before ${before}, after ${after}`,
  );
  const b2 = await page.locator("[data-sweep-main]").boundingBox();
  await page.mouse.move(b2!.x + b2!.width / 2, b2!.y + b2!.height / 2);
  // At its end (a short sidebar), the notch goes up.
  const max = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>("[data-sweep-main]")!;
    return el.scrollHeight - el.clientHeight;
  });
  const up = after >= max - 1;
  await page.mouse.wheel(0, up ? -100 : 100);
  await page.waitForTimeout(1200);
  const moved = await mainTop(page);
  r.ok(
    `${path}: drive — the wheel still moves it`,
    up ? moved < after : moved > after,
    `${after} → ${moved} (${up ? "up" : "down"}, max ${max})`,
  );
}
const r = report("auto-scroll — every app's vertical scrollers");

interface Found {
  owned: number;
  declared: string[];
  neither: string[];
}

await withBrowser(async (h) => {
  for (const path of paths) {
    const { page } = await h.session({
      viewport: { width: 1400, height: 900 },
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const failedLoads: string[] = [];
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      // A resource the app could not load (a thumbnail's 404) is the app's
      // data, not a scroller's: listed, never the verdict.
      if (m.text().startsWith("Failed to load resource"))
        failedLoads.push(m.location().url);
      else errors.push(m.text());
    });
    await boot(page, pathUrl(path), { timeoutMs: 60_000, settleMs: 2500 });
    const found = await page.evaluate((): Found => {
      const out: Found = { owned: 0, declared: [], neither: [] };
      const name = (el: Element): string => {
        const attrs = [...el.attributes]
          .filter((a) => a.name.startsWith("data-") || a.name === "role")
          .map((a) => (a.value ? `${a.name}=${a.value.slice(0, 40)}` : a.name))
          .join(" ");
        const cls =
          typeof el.className === "string"
            ? el.className.split(/\s+/).slice(0, 4).join(".")
            : "";
        return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""} ${attrs}`.trim();
      };
      const walk = (root: Document | ShadowRoot): void => {
        for (const el of root.querySelectorAll<HTMLElement>("*")) {
          if (el.shadowRoot) walk(el.shadowRoot);
          if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) continue;
          // A form control's scroll is the browser's own editing (no child
          // of ours can live in it).
          if (el.matches("textarea, input, select")) continue;
          // A box that scrolls or clips sideways computes overflow-y: auto
          // too: vertical only when it is a declared scroller or overflows.
          if (
            !el.hasAttribute("data-scroller") &&
            el.scrollHeight <= el.clientHeight + 1
          )
            continue;
          if (el.hasAttribute("data-scroll-owned")) out.owned++;
          else if (el.hasAttribute("data-scroll-unowned"))
            out.declared.push(
              `${el.getAttribute("data-scroll-unowned")}: ${name(el)}`,
            );
          else out.neither.push(name(el));
        }
      };
      walk(document);
      return out;
    });
    r.ok(`${path}: no page error`, errors.length === 0, errors.join(" | "));
    const line = `${found.owned} owned, ${found.declared.length} declared, ${found.neither.length} neither`;
    if (strict)
      r.ok(
        `${path}: every vertical scroller owned or declared`,
        found.neither.length === 0,
        `${line}: ${found.neither.join(" ; ")}`,
      );
    else r.ok(`${path}: ${line}`, true);
    if (drive) {
      const before = errors.length;
      await driveMain(page, path);
      r.ok(
        `${path}: no page error while driven`,
        errors.length === before,
        errors.slice(before).join(" | "),
      );
    }
    for (const u of failedLoads) console.log(`   load failed  ${u}`);
    for (const d of found.declared) console.log(`   declared  ${d}`);
    for (const n of found.neither) console.log(`   neither   ${n}`);
    await page.close();
  }
});

await r.finish();
