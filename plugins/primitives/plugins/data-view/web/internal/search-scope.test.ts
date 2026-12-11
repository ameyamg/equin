import { describe, expect, test } from "bun:test";
import { clause, or } from "@plugins/network/plugins/live/plugins/filter/core";
import { liveWhereParts, searchEverywhereInEffect } from "./search-scope";

const scope = clause("account", "eq", "a");
const view = clause("mailboxes", "hasAny", ["role:inbox"]);
const search = or(clause("query", "contains", "hello"));
const fold = { by: "bundle", head: "foldHead" };
const everywhere = {
  where: clause("mailboxes", "hasNone", ["role:spam", "role:trash"]),
  label: "All mail",
};

describe("searchEverywhereInEffect", () => {
  test("only under a typed search, scope everywhere, on a source declaring it", () => {
    expect(searchEverywhereInEffect(everywhere, "everywhere", search)).toBe(
      everywhere,
    );
    expect(searchEverywhereInEffect(everywhere, "view", search)).toBeNull();
    expect(
      searchEverywhereInEffect(everywhere, "everywhere", undefined),
    ).toBeNull();
    expect(searchEverywhereInEffect(null, "everywhere", search)).toBeNull();
  });
});

describe("liveWhereParts", () => {
  test("no search: scope, the view's filter, the fold's heads", () => {
    const parts = liveWhereParts({
      scope,
      view,
      fold,
      search: undefined,
      everywhere: null,
    });
    const head = or(
      clause("bundle", "isEmpty"),
      clause("foldHead", "eq", true),
    );
    expect(parts.unfolded).toEqual([scope, view]);
    expect(parts.base).toEqual([scope, view, head]);
    expect(parts.parts).toEqual([scope, view, head]);
    expect(parts.fold).toEqual(fold);
  });

  test("searching in the view: the search suspends the fold, as every fold", () => {
    const parts = liveWhereParts({
      scope,
      view,
      fold,
      search,
      everywhere: null,
    });
    expect(parts.unfolded).toEqual([scope, view]);
    expect(parts.base).toEqual([scope, view]);
    expect(parts.parts).toEqual([scope, view, search]);
    expect(parts.fold).toBeNull();
  });

  test("everywhere: the view's filter and fold dropped for the source's where", () => {
    const parts = liveWhereParts({ scope, view, fold, search, everywhere });
    expect(parts.unfolded).toEqual([scope, everywhere.where]);
    expect(parts.base).toEqual([scope, everywhere.where]);
    expect(parts.parts).toEqual([scope, everywhere.where, search]);
    expect(parts.fold).toBeNull();
  });

  test("an everywhere with no where of its own is the source's scope", () => {
    const parts = liveWhereParts({
      scope: undefined,
      view,
      fold: null,
      search,
      everywhere: { where: null, label: "All" },
    });
    expect(parts.parts).toEqual([search]);
    expect(parts.base).toEqual([]);
  });
});
