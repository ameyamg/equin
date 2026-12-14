import { describe, expect, it } from "bun:test";
import { symbolBody } from "@plugins/ui/plugins/icons/machine";
import {
  ALL_STYLE_KEYS,
  resolveIcon,
  resolveSymbol,
  type SymbolName,
} from "@plugins/ui/plugins/icons/core";
import {
  allSavedSymbolNames,
  isSavedSymbolName,
} from "@plugins/ui/plugins/icons/plugins/saved-names/core";
import { ICON_MANIFEST } from "../../server/internal/icon-manifest.generated";
import { defaultSymbolBody } from "./sprites";
import { withSymbolSets } from "./symbol-sets";

// A Material name no code writes as a literal: what a project app's manifest
// may name (report-1797256184-kovjz2: "candle" failed the menu-bar catalog).
const OFF_MANIFEST = "candle" as SymbolName;

describe("defaultSymbolBody", () => {
  it("is the default style's drawing at rest, the one symbolBody reads from the sets", async () => {
    for (const name of ["home", ICON_MANIFEST.symbols[0]!] as SymbolName[]) {
      expect(await defaultSymbolBody(name)).toEqual(await symbolBody(name));
    }
  });

  it("draws a name the manifest does not hold, as symbolBody does", async () => {
    expect(isSavedSymbolName(OFF_MANIFEST)).toBe(true);
    // Fails if code ever writes symbol("candle"): pick another name no code
    // writes, or the case no longer covers an off-manifest name.
    expect(
      (ICON_MANIFEST.symbols as readonly string[]).includes(OFF_MANIFEST),
    ).toBe(false);
    expect(await defaultSymbolBody(OFF_MANIFEST)).toEqual(
      await symbolBody(OFF_MANIFEST),
    );
  });
});

// Every name a store may hold (a project's app icon, a saved icon) is drawn
// at run time in whatever style its scope picks: an icon-set upgrade that
// leaves a name undrawable in some style fails here, before it lands.
describe("every installed symbol name", () => {
  it("draws in every style", async () => {
    const failures = await withSymbolSets((sets) => {
      const failed: string[] = [];
      for (const name of allSavedSymbolNames()) {
        for (const key of ALL_STYLE_KEYS) {
          try {
            const { set, iconifyName } = resolveSymbol(sets, name, key);
            resolveIcon(set, iconifyName);
          } catch (err) {
            failed.push(`${name} @ ${key}: ${String(err)}`);
          }
        }
      }
      return failed;
    });
    expect(failures).toEqual([]);
  });
});
