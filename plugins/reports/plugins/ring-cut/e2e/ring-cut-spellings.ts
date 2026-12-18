// Ring-cut probe: draws, on a live page of this build, one ring in each
// spelling the outside-ring syntax guards cannot read — cut by a clipping box
// or covered by an opaque sticky header — plus rings that must NOT be
// reported (room to spare, inset, a cut-out, a whole element scrolled under
// the header, a translucent wash), and checks which `ring-cut` reports the page's ring watch sends.
//
//   ./equin run plugins/reports/plugins/ring-cut/e2e/ring-cut-spellings.ts
//
// The probe boxes are put straight under <body>, each with its own
// aria-label, so each is its own fingerprint (no lineage to share). Exit 1
// when an expected report is missing or an unexpected one is sent.

import {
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
    manual: ["external-effects"],
    why: "Files real ring-cut reports into the target worktree's DB.",
  },
} satisfies E2eScript;

const url = pathUrl("/settings");
const r = report("ring-cut spellings");

/** Each probe: its label, whether a report is expected, and its markup. */
const PROBES: { label: string; expect: "clipped" | "covered" | null }[] = [
  { label: "probe-var-spread", expect: "clipped" },
  { label: "probe-custom-property", expect: "clipped" },
  { label: "probe-vw-unit", expect: "clipped" },
  { label: "probe-element-style", expect: "clipped" },
  { label: "probe-outline-offset-var", expect: "clipped" },
  { label: "probe-window-edge", expect: "clipped" },
  { label: "probe-covered-by-sticky", expect: "covered" },
  { label: "probe-covered-by-black", expect: "covered" },
  { label: "probe-under-translucent", expect: null },
  { label: "probe-room-to-spare", expect: null },
  { label: "probe-inset", expect: null },
  { label: "probe-cutout", expect: null },
  { label: "probe-under-sticky", expect: null },
];

await withBrowser(async (h) => {
  const { page } = await h.session({});
  const sent: { cause: string; label: string; message: string }[] = [];
  page.on("request", (req) => {
    if (!req.url().includes("/api/reports") || req.method() !== "POST") return;
    const body = req.postDataJSON() as {
      kind?: string;
      message?: string;
      data?: { cause: string; element: { element: string } };
    };
    if (body.kind !== "ring-cut" || body.data === undefined) return;
    const label =
      PROBES.find((p) => body.data!.element.element.includes(p.label))?.label ??
      body.data.element.element;
    sent.push({ cause: body.data.cause, label, message: body.message ?? "" });
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  const before = sent.length;

  await page.evaluate(() => {
    const host = document.createElement("div");
    host.style.cssText =
      "position:fixed;left:40px;top:40px;z-index:99999;display:flex;flex-wrap:wrap;gap:24px;width:900px;background:#fff;padding:24px";
    document.body.append(host);
    // A clipping box with one child flush against its top-left corner.
    const clipped = (label: string, style: string) => {
      const clip = document.createElement("div");
      clip.style.cssText =
        "overflow:hidden;width:120px;height:60px;background:#eee";
      const el = document.createElement("div");
      el.setAttribute("aria-label", label);
      el.style.cssText = `width:80px;height:30px;background:#ccc;${style}`;
      clip.append(el);
      host.append(clip);
      return el;
    };
    host.style.setProperty("--probe-w", "3px");
    host.style.setProperty("--probe-ring", "0 0 0 3px rgb(220 38 38)");
    clipped(
      "probe-var-spread",
      "box-shadow:0 0 0 var(--probe-w) rgb(220 38 38)",
    );
    clipped("probe-custom-property", "box-shadow:var(--probe-ring)");
    clipped("probe-vw-unit", "box-shadow:0 0 0 0.4vw rgb(220 38 38)");
    const scripted = clipped("probe-element-style", "");
    scripted.style.boxShadow = `0 0 0 ${1 + 2}px rgb(220 38 38)`;
    clipped(
      "probe-outline-offset-var",
      "outline:2px solid rgb(220 38 38);outline-offset:var(--probe-w)",
    );
    // Room on every side: margin past the ring.
    clipped(
      "probe-room-to-spare",
      "margin:8px;box-shadow:0 0 0 3px rgb(220 38 38)",
    );
    clipped("probe-inset", "box-shadow:inset 0 0 0 3px rgb(220 38 38)");
    const cutout = clipped("probe-cutout", "box-shadow:0 0 0 2px #fff");
    cutout.classList.add("cutout-regular");

    // A ring flush with the window's left edge.
    const edge = document.createElement("div");
    edge.setAttribute("aria-label", "probe-window-edge");
    edge.style.cssText =
      "position:fixed;left:0;bottom:40px;width:80px;height:30px;background:#ccc;z-index:99999;box-shadow:0 0 0 calc(1px + 2px) rgb(220 38 38)";
    document.body.append(edge);

    // A scroller with an opaque sticky header over its first card, scrolled
    // by `scrollTop`: at 0 the card sits whole right under the header (its
    // ring's top band covered); at 20 the card itself runs under it (the
    // card covered, ring and all — not a covered ring).
    const scrollerWith = (
      label: string,
      ring: string,
      scrollTop: number,
      cover = "#333",
    ) => {
      const scroller = document.createElement("div");
      scroller.style.cssText =
        "overflow:auto;width:200px;height:160px;background:#fafafa;padding:0 12px";
      const header = document.createElement("div");
      header.style.cssText = `position:sticky;top:0;height:30px;background:${cover};z-index:1`;
      const el = document.createElement("div");
      el.setAttribute("aria-label", label);
      el.style.cssText = `height:40px;background:#ccc;${ring}`;
      const filler = document.createElement("div");
      filler.style.cssText = "height:400px";
      scroller.append(header, el, filler);
      host.append(scroller);
      scroller.scrollTop = scrollTop;
    };
    scrollerWith(
      "probe-covered-by-sticky",
      "box-shadow:0 0 0 3px rgb(220 38 38)",
      0,
    );
    scrollerWith("probe-under-sticky", "outline:2px solid rgb(220 38 38)", 20);
    // Black is `rgb(0, 0, 0)`: opaque, though its last channel is 0.
    scrollerWith(
      "probe-covered-by-black",
      "box-shadow:0 0 0 3px rgb(220 38 38)",
      0,
      "rgb(0 0 0)",
    );
    // A translucent wash over the ring lets it show: no cover.
    scrollerWith(
      "probe-under-translucent",
      "box-shadow:0 0 0 3px rgb(220 38 38)",
      0,
      "rgb(0 0 0 / 0.05)",
    );
  });
  // The watch audits in idle time and confirms 600 ms later: wait for every
  // expected report (bounded), then a little more for any unexpected one.
  const expected = PROBES.filter((p) => p.expect !== null).map((p) => p.label);
  const deadline = Date.now() + 30_000;
  while (
    Date.now() < deadline &&
    !expected.every((l) => sent.slice(before).some((s) => s.label === l))
  )
    await page.waitForTimeout(250);
  await page.waitForTimeout(2000);

  const got = sent.slice(before);
  for (const s of got) r.note(`sent: ${s.cause} ${s.label} — ${s.message}`);
  for (const p of PROBES) {
    const hit = got.find((s) => s.label === p.label);
    if (p.expect === null)
      r.ok(`${p.label}: not reported`, hit === undefined, hit?.message);
    else r.eq(`${p.label}: reported`, hit?.cause, p.expect);
  }
  // Any other ring-cut report this page sent is a false positive.
  const others = got.filter((s) => !PROBES.some((p) => p.label === s.label));
  r.ok(
    "no other ring-cut report",
    others.length === 0,
    others.map((s) => s.message).join("; "),
  );
});
await r.finish();
