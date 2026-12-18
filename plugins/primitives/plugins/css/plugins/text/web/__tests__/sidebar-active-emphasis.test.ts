import { describe, expect, it } from "vitest";
import { SIDEBAR_ACTIVE_EMPHASIS_CLASS } from "@plugins/primitives/plugins/css/plugins/ui-kit/web/testing";
import { PICK_EMPHASES } from "../../core";

// ui-kit's sidebar draws the current nav row's weight per `sidebarActiveEmphasis`
// name but cannot import text core at run time (text web imports ui-kit), so
// it keys its map by the names by hand. This holds them equal to the pick
// vocabulary: a new emphasis fails here until the sidebar draws it.
describe("sidebar current row emphasis", () => {
  it("draws every PICK_EMPHASES name", () => {
    expect(Object.keys(SIDEBAR_ACTIVE_EMPHASIS_CLASS).sort()).toEqual(
      [...PICK_EMPHASES].sort(),
    );
  });
});
