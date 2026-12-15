import { describe, expect, test } from "bun:test";
import { trailingElementStart } from "./trailing";

const isQuote = (el: { name: string }) => el.name === "blockquote";

describe("trailingElementStart", () => {
  test("the element the document ends with", () => {
    const html = "<div><p>Hi</p><br><blockquote>old</blockquote>\n</div>";
    expect(trailingElementStart(html, isQuote)).toBe(
      html.indexOf("<blockquote"),
    );
  });

  test("none when text follows it", () => {
    const html = "<blockquote>old</blockquote><p>My answer</p>";
    expect(trailingElementStart(html, isQuote)).toBeNull();
  });

  test("none when an image follows it", () => {
    expect(
      trailingElementStart('<blockquote>x</blockquote><img src="a">', isQuote),
    ).toBeNull();
  });

  test("the outermost one: nested matches are not offered", () => {
    const html =
      "<p>a</p><blockquote>b<blockquote>c</blockquote>d</blockquote>";
    expect(trailingElementStart(html, isQuote)).toBe(
      html.indexOf("<blockquote"),
    );
  });

  test("the first of several trailing ones", () => {
    const html =
      "<p>a</p><blockquote>b</blockquote>&nbsp;<blockquote>c</blockquote>";
    expect(trailingElementStart(html, isQuote)).toBe(
      html.indexOf("<blockquote"),
    );
  });

  test("a later one after text between is the start", () => {
    const html =
      "<blockquote>b</blockquote><p>reply</p><blockquote>c</blockquote>";
    expect(trailingElementStart(html, isQuote)).toBe(
      html.lastIndexOf("<blockquote"),
    );
  });

  test("an undrawn style after it is not content", () => {
    const html = "<p>a</p><blockquote>b</blockquote><style>p{x:y}</style>";
    expect(trailingElementStart(html, isQuote)).toBe(
      html.indexOf("<blockquote"),
    );
  });
});
