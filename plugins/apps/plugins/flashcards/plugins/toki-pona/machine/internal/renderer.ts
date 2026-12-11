import { readyNow } from "@plugins/infra/plugins/deps/deps";
import { downloadedFile } from "@plugins/infra/plugins/deps/plugins/download/deps";
import {
  onDepInstallSettled,
  requestDep,
} from "@plugins/infra/plugins/deps/server";
import { withDeadline } from "@plugins/packages/plugins/deadline/core";
import { CardKindUnavailableError } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { SITELEN_WASM_FILE, sitelenSitelenRendererDep } from "../../deps";
import { instantiateSitelen, type SitelenRenderer } from "./sitelen-wasm";

/**
 * How long a write waits for the renderer's first install (a 4 MB download).
 * A bound around a third-party download, not a fix: past it the write is
 * refused, the install goes on, and the next write finds it ready.
 */
const INSTALL_WAIT_MS = 45_000;

/** One render: the SVG, or what the renderer warned about. */
export type SitelenRender =
  { ok: true; svg: string } | { ok: false; problems: string[] };

async function readyRenderer() {
  const now = await readyNow(sitelenSitelenRendererDep);
  if (now.kind === "ready") return now.ready;
  if (now.kind === "failed")
    throw new CardKindUnavailableError(
      "the sitelen sitelen renderer failed to install (Debug → Dependencies, `sitelen-sitelen-renderer`); nothing was written",
    );
  // Absent or installing: ask for it and wait for that install to end.
  const settled = new Promise<void>((resolve) => {
    const off = onDepInstallSettled(sitelenSitelenRendererDep, () => {
      off();
      resolve();
    });
  });
  await requestDep(sitelenSitelenRendererDep);
  await withDeadline(
    settled,
    INSTALL_WAIT_MS,
    () =>
      new CardKindUnavailableError(
        "the sitelen sitelen renderer (4 MB) is still being installed: nothing was written, call again in a minute",
      ),
  );
  const after = await readyNow(sitelenSitelenRendererDep);
  if (after.kind !== "ready")
    throw new CardKindUnavailableError(
      `the sitelen sitelen renderer is not installed (${after.kind}): nothing was written`,
    );
  return after.ready;
}

let loaded: { wasmPath: string; renderer: Promise<SitelenRenderer> } | null =
  null;

/** The renderer, instantiated once per installed identity. */
async function renderer(): Promise<SitelenRenderer> {
  const ready = await readyRenderer();
  const wasmPath = downloadedFile(ready, SITELEN_WASM_FILE);
  if (loaded?.wasmPath !== wasmPath) {
    const load = async () =>
      instantiateSitelen(await Bun.file(wasmPath).arrayBuffer());
    loaded = { wasmPath, renderer: load() };
  }
  return loaded.renderer;
}

/**
 * The renderer's global `<style>` (black strokes) is removed: the page colours
 * the picture from its theme (`web/components/toki-pona-face.css`).
 */
export function stripStyle(svg: string): string {
  return svg.replace(/<style>[^<]*<\/style>/g, "");
}

/** Render each text's sitelen sitelen picture, in order. */
export async function renderSitelenSitelen(
  texts: readonly string[],
): Promise<SitelenRender[]> {
  const r = await renderer();
  return texts.map((text) => {
    const { svg, warnings } = r.render(text);
    if (warnings.length > 0)
      return {
        ok: false,
        problems: warnings.map((w) =>
          w.type === "illegal_token"
            ? `sitelen sitelen has no glyph for "${w.value}" (not a Toki Pona word it knows; a proper name starts with a capital)`
            : `sitelen sitelen renderer: ${w.type}${w.value === undefined ? "" : ` "${w.value}"`}`,
        ),
      };
    return { ok: true, svg: stripStyle(svg) };
  });
}
