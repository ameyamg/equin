import { describe, expect, test } from "bun:test";
import type { ViewState } from "@plugins/primitives/plugins/data-view/web";
import {
  and,
  clause,
  encodeFilter,
  or,
} from "@plugins/network/plugins/live/plugins/filter/core";
import { jukeboxSongs } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { rowGroup, sectionGroup, viewPlaylistQuery } from "./song-scope";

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

describe("viewPlaylistQuery", () => {
  const scope = { kind: "all" } as const;

  test("the view's search and filters narrow the scope; its whole order is kept", () => {
    const viewWhere = and(
      clause("source", "eq", "youtube"),
      or(
        clause("title", "contains", "night"),
        clause("artist", "contains", "night"),
      ),
    );
    const query = viewPlaylistQuery(scope, {
      kind: "ready",
      viewWhere,
      orderBy: [
        ["artist", "asc"],
        ["addedAt", "desc"],
      ],
    });
    expect(query).toEqual({
      scope,
      where: encodeFilter(viewWhere, jukeboxSongs.filterable),
      orderBy: [
        { field: "artist", direction: "asc" },
        { field: "addedAt", direction: "desc" },
      ],
    });
  });

  test("a view narrowing nothing plays the whole scope (one group of it)", () => {
    const group = { by: "artist", value: "Justice" } as const;
    expect(
      viewPlaylistQuery(
        scope,
        { kind: "ready", viewWhere: undefined, orderBy: [["title", "asc"]] },
        group,
      ),
    ).toEqual({
      scope,
      group,
      orderBy: [{ field: "title", direction: "asc" }],
    });
  });

  test("a view that cannot be read, or an order a playlist cannot follow, refuses", () => {
    expect(() => viewPlaylistQuery(scope, { kind: "loading" })).toThrow(
      /still loading/,
    );
    const error = new Error("This view filters on a rule it cannot run");
    expect(() => viewPlaylistQuery(scope, { kind: "error", error })).toThrow(
      error,
    );
    expect(() =>
      viewPlaylistQuery(scope, {
        kind: "ready",
        viewWhere: undefined,
        orderBy: [["tags", "asc"]],
      }),
    ).toThrow(/"tags"/);
  });
});
