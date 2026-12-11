import { z } from "zod";
import { Log } from "@plugins/primitives/plugins/log-channels/server";

const log = Log.channel("sitelen-sitelen");

/**
 * The sitelen sitelen renderer's wasm, bound by hand. Its wasm-bindgen glue
 * (a JS module beside the wasm) is not loaded: a backend never imports code by
 * a computed path, and the wasm is pinned by sha256 (`deps/`), so its ABI is
 * fixed — the four imports below are named with the hashes this build
 * expects, and a different wasm fails to instantiate rather than misbehave.
 * Mirrors the glue of the pinned build (v0.3.0, commit 6638ebb), keeping only
 * `render_with_warnings`.
 */
interface SitelenExports {
  memory: WebAssembly.Memory;
  __wbindgen_externrefs: WebAssembly.Table;
  __wbindgen_malloc: (len: number, align: number) => number;
  __wbindgen_realloc: (
    ptr: number,
    oldLen: number,
    newLen: number,
    align: number,
  ) => number;
  __wbindgen_free: (ptr: number, len: number, align: number) => void;
  __externref_table_dealloc: (idx: number) => void;
  __wbindgen_start: () => void;
  render_with_warnings: (
    ptr: number,
    len: number,
    hasRatio: number,
    ratio: number,
  ) => [number, number, number];
  renderresult_svg: (ptr: number) => [number, number];
  renderresult_warnings: (ptr: number) => unknown;
  __wbg_renderresult_free: (ptr: number, owned: number) => void;
}

/** What the renderer warns about a text (an unknown word: `illegal_token`). */
const WarningsSchema = z.array(
  z.object({ type: z.string(), value: z.string().optional() }),
);
export type SitelenWarning = z.infer<typeof WarningsSchema>[number];

export interface SitelenRenderer {
  /** The SVG of `text`, and what the renderer warned about it. */
  render(text: string): { svg: string; warnings: SitelenWarning[] };
}

export async function instantiateSitelen(
  bytes: ArrayBuffer,
): Promise<SitelenRenderer> {
  let wasm: SitelenExports | undefined;
  const ex = (): SitelenExports => {
    if (wasm === undefined) throw new Error("sitelen wasm: not instantiated");
    return wasm;
  };
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true });
  const encoder = new TextEncoder();
  const bytesAt = () => new Uint8Array(ex().memory.buffer);
  const readString = (ptr: number, len: number) =>
    decoder.decode(bytesAt().subarray(ptr >>> 0, (ptr >>> 0) + len));
  const imports = {
    wbg: {
      __wbg___wbindgen_throw_b855445ff6a94295: (ptr: number, len: number) => {
        throw new Error(readString(ptr, len));
      },
      // The renderer's own console logging (glyph registry warnings).
      __wbg_log_ceecb5fbf128b811: (ptr: number, len: number) => {
        log.publish(readString(ptr, len));
      },
      // `Ref(String) -> Externref`: a string the wasm hands to JS.
      __wbindgen_cast_2241b6af4c4b2941: (ptr: number, len: number) =>
        readString(ptr, len),
      __wbindgen_init_externref_table: () => {
        const table = ex().__wbindgen_externrefs;
        const offset = table.grow(4);
        table.set(0, undefined);
        table.set(offset + 0, undefined);
        table.set(offset + 1, null);
        table.set(offset + 2, true);
        table.set(offset + 3, false);
      },
    },
  };
  const { instance } = await WebAssembly.instantiate(bytes, imports);
  wasm = instance.exports as unknown as SitelenExports;
  wasm.__wbindgen_start();

  const passString = (s: string): [number, number] => {
    const buf = encoder.encode(s);
    const ptr = ex().__wbindgen_malloc(buf.length, 1) >>> 0;
    bytesAt().set(buf, ptr);
    return [ptr, buf.length];
  };
  const takeExternref = (idx: number): unknown => {
    const value: unknown = ex().__wbindgen_externrefs.get(idx);
    ex().__externref_table_dealloc(idx);
    return value;
  };

  return {
    render(text) {
      const w = ex();
      const [ptr, len] = passString(text);
      const [result, errIdx, isErr] = w.render_with_warnings(ptr, len, 0, 0);
      if (isErr) {
        const err = takeExternref(errIdx);
        throw new Error(`sitelen sitelen renderer: ${String(err)}`);
      }
      try {
        const [sPtr, sLen] = w.renderresult_svg(result);
        let svg: string;
        try {
          svg = readString(sPtr, sLen);
        } finally {
          w.__wbindgen_free(sPtr, sLen, 1);
        }
        const raw = w.renderresult_warnings(result);
        // The pinned build hands its warnings over as a JSON string.
        const warnings = WarningsSchema.parse(
          typeof raw === "string" ? JSON.parse(raw) : raw,
        );
        return { svg, warnings };
      } finally {
        w.__wbg_renderresult_free(result, 0);
      }
    },
  };
}
