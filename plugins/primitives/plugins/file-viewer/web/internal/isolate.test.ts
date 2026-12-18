import { describe, expect, test } from "bun:test";
import { frameAllowances, isolateHtml } from "./isolate";

describe("isolateHtml", () => {
  test("puts the policy right after the doctype", () => {
    const out = isolateHtml(
      "<!DOCTYPE html><html><script>x</script></html>",
      "own",
    );
    expect(
      out.startsWith(
        '<!DOCTYPE html><meta http-equiv="Content-Security-Policy"',
      ),
    ).toBe(true);
    expect(out.indexOf("Content-Security-Policy")).toBeLessThan(
      out.indexOf("<script>"),
    );
  });

  test("leads a document with no doctype", () => {
    expect(
      isolateHtml("<p>hi</p>", "own").startsWith("<meta http-equiv="),
    ).toBe(true);
  });

  test("a stranger's page may fetch nothing", () => {
    const out = isolateHtml('<img src="https://t.example/p.gif">', "untrusted");
    expect(out).toContain("default-src 'none'");
    const at = out.indexOf("Content-Security-Policy");
    const policy = out.slice(at, out.indexOf('">', at));
    expect(policy).not.toContain("https:");
  });

  test("a stranger's links open a tab, never the frame", () => {
    expect(
      isolateHtml("<a href='https://x.example'>x</a>", "untrusted").startsWith(
        '<base target="_blank">',
      ),
    ).toBe(true);
    expect(isolateHtml("<p>hi</p>", "own")).not.toContain("<base");
  });
});

describe("frameAllowances", () => {
  test("a stranger's page runs no script and sends no form", () => {
    const allow = frameAllowances("untrusted");
    expect(allow).not.toContain("scripts");
    expect(allow).not.toContain("forms");
  });

  test("the user's own page runs as a page", () => {
    expect(frameAllowances("own")).toContain("scripts");
  });
});
