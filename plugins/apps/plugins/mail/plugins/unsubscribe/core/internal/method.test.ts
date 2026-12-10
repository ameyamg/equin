import { expect, test } from "bun:test";
import { parseMailto, unsubscribeMethod, unsubscribeMethods } from "./method";
import { rarelyOpened } from "./offer";

const h = (
  unsubscribe: string | null,
  unsubscribePost: string | null = null,
) => ({
  unsubscribe,
  unsubscribePost,
});

test("an https URI with List-Unsubscribe=One-Click is one-click", () => {
  expect(
    unsubscribeMethod(
      h(
        "<mailto:leave@list.example.com?subject=unsubscribe>, <https://list.example.com/u/abc>",
        "List-Unsubscribe=One-Click",
      ),
    ),
  ).toEqual({ via: "one-click", url: "https://list.example.com/u/abc" });
});

test("without the Post header, a mailto wins over a page", () => {
  expect(
    unsubscribeMethod(
      h(
        "<https://list.example.com/u/abc>, <mailto:leave@list.example.com?subject=Bye%20now>",
      ),
    ),
  ).toEqual({
    via: "mailto",
    to: "leave@list.example.com",
    subject: "Bye now",
    body: "unsubscribe",
    uri: "mailto:leave@list.example.com?subject=Bye%20now",
  });
});

test("a page alone is a link; an http one-click is not one-click", () => {
  expect(unsubscribeMethod(h("<https://x.example/u>"))).toEqual({
    via: "link",
    url: "https://x.example/u",
  });
  expect(
    unsubscribeMethod(h("<http://x.example/u>", "List-Unsubscribe=One-Click")),
  ).toEqual({ via: "link", url: "http://x.example/u" });
});

test("nothing usable is null", () => {
  expect(unsubscribeMethod(h(null))).toBeNull();
  expect(
    unsubscribeMethod(h("<ftp://x.example/u>, <mailto:not-an-address>")),
  ).toBeNull();
  expect(unsubscribeMethod(h("<javascript:alert(1)>"))).toBeNull();
});

test("a bare URI (no brackets) is read", () => {
  expect(unsubscribeMethod(h("mailto:u@x.example"))).toMatchObject({
    via: "mailto",
    to: "u@x.example",
  });
});

test("a mailto names exactly one address", () => {
  expect(parseMailto("mailto:a@x.example,b@x.example")).toBeNull();
  expect(parseMailto("mailto:?to=a@x.example&body=stop")).toMatchObject({
    to: "a@x.example",
    body: "stop",
  });
});

test("rarely opened: ≥ 90% unread over ≥ 10 seen", () => {
  expect(rarelyOpened({ seen: 9, opened: 0 })).toBe(false);
  expect(rarelyOpened({ seen: 10, opened: 1 })).toBe(true);
  expect(rarelyOpened({ seen: 26, opened: 1 })).toBe(true);
  expect(rarelyOpened({ seen: 10, opened: 2 })).toBe(false);
});

test("every way, best first: one-click, then the mail, then the page (the one-click URI is a page too)", () => {
  expect(
    unsubscribeMethods(
      h(
        "<https://list.example.com/u/abc>, <mailto:leave@list.example.com>",
        "List-Unsubscribe=One-Click",
      ),
    ).map((m) => m.via),
  ).toEqual(["one-click", "mailto", "link"]);
  expect(
    unsubscribeMethods(
      h("<https://list.example.com/u/abc>", "List-Unsubscribe=One-Click"),
    ),
  ).toEqual([
    { via: "one-click", url: "https://list.example.com/u/abc" },
    { via: "link", url: "https://list.example.com/u/abc" },
  ]);
  expect(unsubscribeMethods(h(null))).toEqual([]);
});
