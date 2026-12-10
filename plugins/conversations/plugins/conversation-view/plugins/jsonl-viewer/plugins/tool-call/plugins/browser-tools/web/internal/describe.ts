import { describeChromeCall } from "./chrome";
import {
  firstLine,
  num,
  pair,
  str,
  webUrl,
  type BrowserCallInput,
  type BrowserCallView,
} from "./fields";

/**
 * What a browser call shows: a one-line summary and, for the tools that carry
 * code or a list of actions, a body of its own. Two families draw through it —
 * equin's own agent browser (`mcp__equin__browser_<x>`) and the Claude in
 * Chrome extension (`mcp__claude-in-chrome__<x>`, acting in the user's Chrome)
 * — each one table over the tool's short name, so a tool is a row, not a view.
 *
 * Reads each field of the input object for itself (`str`, `num`, …), so it
 * draws a still-streaming input too: any field may be missing, the wrong type,
 * or a string cut short.
 */

/** Which family a browser tool belongs to, and its short name. */
export interface BrowserTool {
  family: "equin" | "chrome";
  tool: string;
}

const CHROME = /^mcp__claude-in-chrome__([a-z_]+)$/;

/**
 * The renderer's match: every Claude in Chrome tool, and equin's browser_*
 * tools by name (their server prefix may vary). Checked in `browserToolOf`'s
 * order, so Chrome's own `browser_batch` is Chrome's.
 */
export const BROWSER_TOOL_MATCH =
  /(?:^mcp__claude-in-chrome__[a-z_]+|browser_(?:javascript|navigate|screenshot|act|find|get_page_text|console|close|viewport|tabs|attach|read_page|network|batch))$/;

export function browserToolOf(toolName: string): BrowserTool {
  const chrome = CHROME.exec(toolName);
  if (chrome) return { family: "chrome", tool: chrome[1]! };
  return { family: "equin", tool: browserToolShortName(toolName) };
}

export type { BrowserCallInput, BrowserCallView } from "./fields";
export { BrowserCallInputSchema } from "./fields";
type Input = BrowserCallInput;

const SUFFIX = /browser_([a-z_]+)$/;

export function browserToolShortName(toolName: string): string {
  const m = SUFFIX.exec(toolName);
  if (!m) throw new Error(`not a browser_* tool: ${toolName}`);
  return m[1]!;
}

/** The target an action acts on: ref, selector or coordinate. */
function targetOf(a: Input): string | undefined {
  const ref = str(a.ref);
  if (ref) return ref;
  const selector = str(a.selector);
  if (selector) return selector;
  const at = pair(a.coordinate);
  return at && `(${at})`;
}

/** "click e12", "fill e3 \"hello\"", "scroll (0, 600)", "wait 500ms". */
export function describeAction(a: Input): string {
  const action = str(a.action) ?? "";
  const parts = [action];
  if (action === "wait") {
    const ms = num(a.ms);
    if (ms !== undefined) parts.push(`${ms}ms`);
    return parts.join(" ");
  }
  const target = targetOf(a);
  if (target) parts.push(target);
  const text = str(a.text) ?? str(a.value);
  if (text) parts.push(JSON.stringify(text));
  const delta = pair(a.delta);
  if (action === "scroll" && delta) parts.push(`[${delta}]`);
  return parts.join(" ");
}

function viewportOf(i: Input): string {
  const w = num(i.width);
  const h = num(i.height);
  const size =
    w !== undefined || h !== undefined ? `${w ?? "–"}×${h ?? "–"}` : "";
  return [size, str(i.colorScheme)].filter(Boolean).join(" ");
}

function filtered(label: string, i: Input, flags: string[]): string {
  const bits = [str(i.pattern) && `/${str(i.pattern)}/`];
  for (const flag of flags) if (i[flag] === true) bits.push(flag);
  const text = bits.filter(Boolean).join(" ");
  return text === "" ? label : text;
}

const TABLE: Record<string, (i: Input) => BrowserCallView> = {
  javascript: (i) => {
    const code = str(i.code);
    return {
      summary: code ? firstLine(code) : "javascript",
      body: code ? { code, lang: "javascript" } : undefined,
    };
  },
  navigate: (i) => ({ summary: str(i.url) ?? "navigate", url: webUrl(i.url) }),
  screenshot: (i) => ({
    summary:
      [str(i.ref), i.fullPage === true ? "full page" : undefined]
        .filter(Boolean)
        .join(" · ") || "viewport",
  }),
  act: (i) => ({ summary: describeAction(i) || "act" }),
  find: (i) => ({ summary: str(i.query) ?? "find" }),
  get_page_text: () => ({ summary: "page text" }),
  console: (i) => ({
    summary: filtered("console", i, ["errorsOnly", "clear"]),
  }),
  close: () => ({ summary: "close session" }),
  viewport: (i) => ({ summary: viewportOf(i) || "viewport" }),
  tabs: (i) => ({
    summary: [str(i.action) ?? "list", str(i.tab)].filter(Boolean).join(" "),
  }),
  attach: () => ({ summary: "attach an e2e run" }),
  read_page: (i) => ({
    summary:
      [
        str(i.ref),
        num(i.depth) !== undefined ? `depth ${num(i.depth)}` : undefined,
      ]
        .filter(Boolean)
        .join(" · ") || "accessibility tree",
  }),
  network: (i) => ({
    summary: filtered("network", i, ["failedOnly", "clear"]),
  }),
  batch: (i) => {
    const actions = Array.isArray(i.actions)
      ? i.actions.filter((a): a is Input => typeof a === "object" && a !== null)
      : [];
    const lines = actions.map(describeAction);
    return {
      summary:
        lines.length === 0
          ? "batch"
          : lines.length === 1
            ? lines[0]!
            : `${lines.length} actions: ${lines[0]} …`,
      body:
        lines.length > 1 ? { code: lines.join("\n"), lang: null } : undefined,
    };
  },
};

export function describeBrowserCall(
  toolName: string,
  input: Input,
): BrowserCallView {
  const tool = browserToolOf(toolName);
  if (tool.family === "chrome") return describeChromeCall(tool.tool, input);
  const row = TABLE[tool.tool];
  if (!row) throw new Error(`no browser tool row for ${toolName}`);
  return row(input);
}
