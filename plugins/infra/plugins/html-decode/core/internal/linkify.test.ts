import { describe, expect, test } from "bun:test";
import { linkifyBareUrls } from "./linkify";

describe("linkifyBareUrls", () => {
  test("a bare URL in text becomes a link; every other byte stays", () => {
    const html =
      '<div style="x">Join\nhttps://teams.microsoft.com/meet/361?p=KD&nbsp;</div>';
    expect(linkifyBareUrls(html)).toBe(
      '<div style="x">Join\n<a href="https://teams.microsoft.com/meet/361?p=KD">https://teams.microsoft.com/meet/361?p=KD</a>&nbsp;</div>',
    );
  });

  test("www. points at https", () => {
    expect(linkifyBareUrls("<p>see www.example.com.</p>")).toBe(
      '<p>see <a href="https://www.example.com">www.example.com</a>.</p>',
    );
  });

  test("an encoded & stays as written, in the href too", () => {
    expect(linkifyBareUrls("x https://a.com/?a=1&amp;b=2 y")).toBe(
      'x <a href="https://a.com/?a=1&amp;b=2">https://a.com/?a=1&amp;b=2</a> y',
    );
  });

  test("sentence punctuation and an unopened bracket stay outside", () => {
    expect(linkifyBareUrls("(see https://x.com/a_(b)).")).toBe(
      '(see <a href="https://x.com/a_(b)">https://x.com/a_(b)</a>).',
    );
  });

  test("text already in a link, a script, a style or the head is left alone", () => {
    const html =
      '<head><title>https://t.com</title></head><a href="https://a.com">https://a.com <b>https://b.com</b></a><style>x{background:url(https://s.com)}</style><!-- https://c.com -->';
    expect(linkifyBareUrls(html)).toBe(html);
  });

  test("a URL after a link closes is linked", () => {
    expect(linkifyBareUrls('<a href="#">x</a> https://y.com')).toBe(
      '<a href="#">x</a> <a href="https://y.com">https://y.com</a>',
    );
  });

  test("not glued to a word or an address; a bare scheme is no URL", () => {
    const html = "a.www.b.com me@www.x.com xhttps://y.com https:// www.";
    expect(linkifyBareUrls(html)).toBe(html);
  });
});
