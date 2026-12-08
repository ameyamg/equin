/**
 * The piano roll in a browser whose WebGPU adapter goes away after the first
 * ask (report-1796755667-nwfnvx / -v565lk): Pixi probes WebGPU once per page
 * and caches the yes, so a later init — the first one, or the remount after a
 * GPU context loss — asks again for an adapter and gets none. The roll must
 * fall back to WebGL, and losing the context mid-playback must not let the
 * cursor drive a destroyed scene ("Cannot set properties of null (setting 'y')").
 *
 * The page's `navigator.gpu` is replaced before any script runs: its first
 * requestAdapter answers an adapter with a device (Pixi's probe says yes), every
 * later one answers null — what a Linux Chrome with a blocklisted or crashed GPU
 * process reports. WebGL stays the browser's own.
 *
 *   ./equin build --composition website
 *   ./equin run plugins/apps/plugins/sonata/plugins/piano-roll/e2e/gpu-adapter-vanishes.ts --out "$EQUIN_SCRATCH/gpu"
 */
import {
  arg,
  numArg,
  pathUrl,
  report,
  snap,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["stateful"],
    why: "Opens a demo song that only the website composition holds.",
  },
} satisfies E2eScript;

const out = arg("out") ?? "/tmp/piano-roll-gpu-adapter-vanishes";
const songPath =
  arg("path") ?? "/about/demo/at/sonata/song/song-1792900000-demo05";
const settleMs = numArg("settle", 60_000);
/** `vanishes` (default): the adapter is there for the first ask only. `none`:
 *  no WebGPU at all — the context-loss half alone, on a first init that works. */
const gpuMode = arg("gpu") ?? "vanishes";

await withBrowser(async (h) => {
  const r = report("piano-roll-gpu-adapter-vanishes");
  const { page, captured } = await h.session();
  const backends: string[] = [];
  let noAdapter = 0;
  page.on("console", (m) => {
    if (m.text().includes("[piano-roll] WebGPU: no adapter")) noAdapter++;
    const hit = /\[piano-roll\] pixi backend: (\w+)/.exec(m.text());
    if (hit?.[1]) backends.push(hit[1]);
  });

  await page.addInitScript((mode) => {
    if (mode === "none") {
      Object.defineProperty(Navigator.prototype, "gpu", {
        get: () => undefined,
        configurable: true,
      });
      return;
    }
    let asks = 0;
    const device = {
      lost: new Promise(() => {}),
      destroy() {},
    };
    const adapter = {
      features: new Set<string>(),
      limits: {},
      requestDevice: async () => device,
    };
    const gpu = {
      requestAdapter: async () => (asks++ === 0 ? adapter : null),
      getPreferredCanvasFormat: () => "bgra8unorm",
    };
    Object.defineProperty(Navigator.prototype, "gpu", {
      get: () => gpu,
      configurable: true,
    });
  }, gpuMode);

  await page.goto(pathUrl(songPath), { waitUntil: "domcontentloaded" });
  const canvas = page.locator("canvas");
  await canvas.first().waitFor({ state: "attached", timeout: settleMs });
  await page.waitForTimeout(1500);
  r.ok(
    "roll drawn on WebGL",
    backends.includes("webgl"),
    `backends: ${backends.join(",") || "none"}`,
  );
  await snap(page, out, "drawn");

  // Play, then lose the WebGL context mid-playback: the canvas remounts while
  // the cursor keeps ticking.
  // A first-visit hint card sits over the transport: click the button itself.
  await page
    .getByRole("button", { name: "Play", exact: true })
    .first()
    .evaluate((b) => (b as HTMLElement).click());
  await page
    .getByRole("button", { name: "Pause", exact: true })
    .first()
    .waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  const ROUNDS = 5;
  let lost = true;
  for (let i = 0; i < ROUNDS && lost; i++) {
    lost = await page.evaluate(() => {
      for (const c of Array.from(document.querySelectorAll("canvas"))) {
        const gl =
          (c.getContext("webgl2") as WebGL2RenderingContext | null) ??
          (c.getContext("webgl") as WebGLRenderingContext | null);
        const ext = gl?.getExtension("WEBGL_lose_context");
        if (ext) {
          ext.loseContext();
          return true;
        }
      }
      return false;
    });
    await page.waitForTimeout(1500);
  }
  r.ok(
    "context lost on the roll's canvas, 5 times",
    lost,
    "no WebGL canvas to lose",
  );
  if (gpuMode === "vanishes") {
    r.ok(
      "every init found no WebGPU adapter and fell back",
      noAdapter >= ROUNDS + 1,
      `${noAdapter} no-adapter fallbacks`,
    );
  }
  r.ok(
    "roll redrawn after each loss",
    backends.filter((b) => b === "webgl").length >= ROUNDS + 1,
    `backends: ${backends.join(",")}`,
  );
  await snap(page, out, "after-loss");

  r.ok(
    "no page errors",
    captured.pageErrors.length === 0,
    captured.pageErrors.join(" | "),
  );
  await r.finish();
});
