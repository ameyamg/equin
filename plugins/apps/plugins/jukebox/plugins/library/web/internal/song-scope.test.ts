import { describe, expect, test } from "bun:test";
import type { ViewState } from "@plugins/primitives/plugins/data-view/web";
import { playlistOrder, rowGroup, sectionGroup } from "./song-scope";

function state(partial: Partial<ViewState>): ViewState {
  return { sort: [], filter: null, ...partial } as ViewState;
}

const byArtist = state({ groupBy: { fieldId: "artist", groupingId: "value" } });
const byYear = state({ groupBy: { fieldId: "addedAt", groupingId: "year" } });

describe("sectionGroup", () => {
  test("a value section plays its value; the None section, the songs without one", () => {
    expect(sectionGroup(byArtist, { key: "Justice", none: false })).toEqual({
      by: "artist",
      value: "Justice",
    });
    expect(sectionGroup(byArtist, { key: "∅", none: true })).toEqual({
      by: "artist",
      value: null,
    });
  });

  test("a date section plays its span, end excluded", () => {
    const g = sectionGroup(byYear, { key: "year:2019", none: false });
    expect(g).toEqual({
      by: "addedAt",
      from: new Date(2019, 0, 1).toISOString(),
      to: new Date(2020, 0, 1).toISOString(),
    });
    const month = sectionGroup(
      state({ groupBy: { fieldId: "addedAt", groupingId: "month" } }),
      { key: "month:2019-12", none: false },
    );
    expect(month).toEqual({
      by: "addedAt",
      from: new Date(2019, 11, 1).toISOString(),
      to: new Date(2020, 0, 1).toISOString(),
    });
  });

  test("no group to play: ungrouped, or grouped by what a playlist cannot narrow by", () => {
    expect(sectionGroup(state({}), { key: "x", none: false })).toBeNull();
    expect(
      sectionGroup(
        state({ groupBy: { fieldId: "tags", groupingId: "value" } }),
        {
          key: "x",
          none: false,
        },
      ),
    ).toBeNull();
  });
});

describe("rowGroup", () => {
  test("a row plays within its own group while the view groups by a value", () => {
    const row = { artist: null, genre: "Electro", source: "youtube" };
    expect(rowGroup(byArtist, row)).toEqual({ by: "artist", value: null });
    expect(rowGroup(byYear, row)).toBeUndefined();
  });
});

describe("playlistOrder", () => {
  test("the view's first sort, when a playlist can order by it", () => {
    expect(
      playlistOrder(state({ sort: [{ fieldId: "title", direction: "asc" }] })),
    ).toEqual({ field: "title", direction: "asc" });
    expect(
      playlistOrder(state({ sort: [{ fieldId: "tags", direction: "asc" }] })),
    ).toBeUndefined();
  });
});
