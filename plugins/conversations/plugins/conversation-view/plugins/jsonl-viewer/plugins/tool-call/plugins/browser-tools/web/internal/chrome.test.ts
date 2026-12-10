import { describe, expect, test } from "bun:test";
import {
  browserToolOf,
  BROWSER_TOOL_MATCH,
  describeBrowserCall,
} from "./describe";
import { readChromeResult } from "./chrome";

const C = (n: string) => `mcp__claude-in-chrome__${n}`;

describe("Claude in Chrome calls", () => {
  test("every chrome tool matches, chrome's browser_batch is chrome's", () => {
    expect(BROWSER_TOOL_MATCH.test(C("gif_creator"))).toBe(true);
    expect(BROWSER_TOOL_MATCH.test("mcp__equin__browser_act")).toBe(true);
    expect(BROWSER_TOOL_MATCH.test("mcp__other__computer")).toBe(false);
    expect(browserToolOf(C("browser_batch"))).toEqual({
      family: "chrome",
      tool: "browser_batch",
    });
  });

  test("computer names the action, its target and its purpose", () => {
    const v = describeBrowserCall(C("computer"), {
      action: "left_click",
      tabId: 1,
      coordinate: [640, 481],
      action_summary: "Focuses the input",
    });
    expect(v.summary).toBe("click (640, 481)");
    expect(v.purpose).toBe("Focuses the input");
    expect(
      describeBrowserCall(C("computer"), { action: "key", text: "Return" })
        .summary,
    ).toBe("key Return");
    expect(
      describeBrowserCall(C("computer"), { action: "type", text: "hi" })
        .summary,
    ).toBe('type "hi"');
    expect(
      describeBrowserCall(C("computer"), { action: "wait", duration: 10 })
        .summary,
    ).toBe("wait 10s");
    expect(
      describeBrowserCall(C("computer"), {
        action: "scroll",
        scroll_direction: "down",
        scroll_amount: 3,
        coordinate: [1, 2],
      }).summary,
    ).toBe("scroll down ×3 (1, 2)");
  });

  test("find, javascript_tool and read_console_messages", () => {
    expect(
      describeBrowserCall(C("find"), { tabId: 1, query: "download button" })
        .summary,
    ).toBe("download button");
    const js = describeBrowserCall(C("javascript_tool"), {
      action: "javascript_exec",
      tabId: 1,
      text: "const a = 1;\na",
    });
    expect(js.summary).toBe("const a = 1;");
    expect(js.body).toEqual({ code: "const a = 1;\na", lang: "javascript" });
    expect(
      describeBrowserCall(C("read_console_messages"), {
        tabId: 1,
        pattern: "CSP",
        onlyErrors: true,
      }).summary,
    ).toBe("/CSP/ · errors only");
  });

  test("navigate links a web address only", () => {
    const v = describeBrowserCall(C("navigate"), {
      url: "https://gemini.google.com/app",
    });
    expect(v.url).toBe("https://gemini.google.com/app");
    expect(describeBrowserCall(C("navigate"), { url: "back" }).url).toBe(
      undefined,
    );
  });

  test("an unknown chrome tool sums up its first text field, never tabId", () => {
    expect(
      describeBrowserCall(C("gif_creator"), { tabId: 3, filename: "x.gif" })
        .summary,
    ).toBe("x.gif");
    expect(describeBrowserCall(C("gif_creator"), {}).summary).toBe("");
  });

  test("a result is cut from its tab context and reminders", () => {
    const r = readChromeResult(
      'Clicked at (1, 2)\n\nTab Context:\n- Available tabs:\n  • tabId 5: "Google "Gemini"" ("https://g.co/a")<system-reminder>batch</system-reminder>',
    );
    expect(r.text).toBe("Clicked at (1, 2)");
    expect(r.tabs).toEqual([
      { id: 5, title: 'Google "Gemini"', url: "https://g.co/a" },
    ]);
    expect(readChromeResult("done")).toEqual({ text: "done", tabs: [] });
  });
});
