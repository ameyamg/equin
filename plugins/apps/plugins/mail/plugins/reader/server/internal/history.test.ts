import { describe, expect, test } from "bun:test";
import { htmlHistoryAt, paintsOwnColours, textHistoryAt } from "./history";

describe("htmlHistoryAt", () => {
  test("a reply's gmail_quote is folded", () => {
    const html =
      '<p style="margin:0;white-space:pre-wrap">Done.</p><br><div class="gmail_quote"><p>On Mon, A wrote:</p><blockquote>old</blockquote></div>';
    expect(htmlHistoryAt(html)).toBe(html.indexOf('<div class="gmail_quote"'));
  });

  test("a forward (gmail_quote without a blockquote) is kept", () => {
    const html =
      '<p>FYI</p><div class="gmail_quote">---------- Forwarded message ---------<p>body</p></div>';
    expect(htmlHistoryAt(html)).toBeNull();
  });

  test("a message that is only a quote is not folded away", () => {
    expect(htmlHistoryAt("<blockquote>old</blockquote>")).toBeNull();
  });

  test("an inline answer below the quote keeps it", () => {
    expect(
      htmlHistoryAt("<p>Hi</p><blockquote>q</blockquote><p>answer</p>"),
    ).toBeNull();
  });
});

describe("textHistoryAt", () => {
  test("trailing > lines with their attribution", () => {
    const text =
      "Sure.\n\nOn Mon, 14 Dec 2026 at 08:40, Ann <a@b.c> wrote:\n> hello\n> there\n";
    expect(textHistoryAt(text)).toBe(text.indexOf("\n\nOn Mon") + 1);
  });

  test("French attribution", () => {
    const text = "Oui.\nLe lun. 14 déc. 2026, Ann a écrit :\n> salut";
    expect(text.slice(0, textHistoryAt(text)!)).toBe("Oui.\n");
  });

  test("none without trailing quote lines", () => {
    expect(textHistoryAt("> quoted\nmy answer")).toBeNull();
  });

  test("only history is not folded", () => {
    expect(textHistoryAt("On Mon, A wrote:\n> x")).toBeNull();
  });
});

describe("paintsOwnColours", () => {
  test("a typed message paints none", () => {
    expect(
      paintsOwnColours('<p style="margin:0;white-space:pre-wrap">Hi</p>'),
    ).toBe(false);
  });

  test.each([
    ["a style sheet", "<style>p{}</style><p>x</p>"],
    ["an inline colour", '<p style="color:#333">x</p>'],
    [
      "an inline background",
      '<td style="padding:0; background-color:#fff">x</td>',
    ],
    ["a bgcolor", '<table bgcolor="#eee"><tr><td>x</td></tr></table>'],
    ["a font colour", '<font color="red">x</font>'],
  ])("%s paints", (_, html) => {
    expect(paintsOwnColours(html)).toBe(true);
  });

  test("a property merely ending in color does not", () => {
    expect(paintsOwnColours('<p style="border-color:red">x</p>')).toBe(false);
  });
});
