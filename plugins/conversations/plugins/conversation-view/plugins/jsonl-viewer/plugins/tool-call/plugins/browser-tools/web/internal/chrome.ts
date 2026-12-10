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
 * The Claude in Chrome extension's tools (`mcp__claude-in-chrome__<x>`), as
 * the same one-line views equin's own browser_* calls draw. A tool this table
 * does not know still gets a card: its input's first telling field.
 */

type Input = BrowserCallInput;

/** Chrome's `computer` action names, as a reader says them. */
const ACTION_WORDS: Record<string, string> = {
  left_click: "click",
  right_click: "right-click",
  double_click: "double-click",
  triple_click: "triple-click",
  left_click_drag: "drag",
  scroll_to: "scroll to",
};

/** "click (640, 481)", "type \"hello\"", "key Return", "wait 10s", "scroll down ×3 (10, 20)". */
export function describeComputerAction(i: Input): string {
  const action = str(i.action) ?? "";
  const parts = [ACTION_WORDS[action] ?? action];
  if (action === "wait") {
    const s = num(i.duration);
    if (s !== undefined) parts.push(`${s}s`);
    return parts.join(" ");
  }
  if (action === "scroll") {
    const direction = str(i.scroll_direction);
    if (direction) parts.push(direction);
    const amount = num(i.scroll_amount);
    if (amount !== undefined) parts.push(`×${amount}`);
  }
  if (action === "left_click_drag") {
    const from = pair(i.start_coordinate);
    if (from) parts.push(`(${from}) →`);
  }
  const ref = str(i.ref);
  const at = pair(i.coordinate);
  if (ref) parts.push(ref);
  else if (at) parts.push(`(${at})`);
  if (action === "zoom" && Array.isArray(i.region)) {
    parts.push(`[${i.region.join(", ")}]`);
  }
  const text = str(i.text);
  if (text) parts.push(action === "key" ? text : JSON.stringify(text));
  return parts.join(" ");
}

function joined(...bits: (string | undefined)[]): string {
  return bits.filter(Boolean).join(" · ");
}

const TABLE: Record<string, (i: Input) => BrowserCallView> = {
  computer: (i) => ({
    summary: describeComputerAction(i) || "computer",
    purpose: str(i.action_summary),
  }),
  navigate: (i) => ({ summary: str(i.url) ?? "navigate", url: webUrl(i.url) }),
  // The note counts the tabs; nothing else to say.
  tabs_context_mcp: () => ({ summary: "" }),
  tabs_create_mcp: () => ({ summary: "new tab" }),
  tabs_close_mcp: (i) => ({
    summary: joined("close tab", num(i.tabId)?.toString()),
  }),
  read_page: (i) => ({
    summary:
      joined(
        str(i.ref_id) ?? str(i.ref),
        str(i.filter),
        num(i.depth) !== undefined ? `depth ${num(i.depth)}` : undefined,
      ) || "accessibility tree",
  }),
  get_page_text: () => ({ summary: "page text" }),
  find: (i) => ({ summary: str(i.query) ?? "find" }),
  form_input: (i) => ({
    summary:
      joined(
        str(i.ref),
        i.value === undefined ? undefined : JSON.stringify(i.value),
      ) || "form input",
  }),
  javascript_tool: (i) => {
    const code = str(i.text) ?? str(i.code);
    return {
      summary: code ? firstLine(code) : "javascript",
      body: code ? { code, lang: "javascript" } : undefined,
    };
  },
  read_console_messages: (i) => ({
    summary:
      joined(
        str(i.pattern) && `/${str(i.pattern)}/`,
        i.onlyErrors === true ? "errors only" : undefined,
      ) || "console",
  }),
  read_network_requests: (i) => ({
    summary: joined(str(i.urlPattern)) || "network",
  }),
  resize_window: (i) => {
    const w = num(i.width);
    const h = num(i.height);
    return {
      summary:
        w !== undefined || h !== undefined
          ? `${w ?? "–"}×${h ?? "–"}`
          : "resize",
    };
  },
  browser_batch: (i) => {
    const steps = Array.isArray(i.actions)
      ? i.actions.filter((a): a is Input => typeof a === "object" && a !== null)
      : [];
    const lines = steps.map((s) => {
      const tool = str(s.tool) ?? str(s.name) ?? "";
      const input =
        typeof s.input === "object" && s.input !== null
          ? (s.input as Input)
          : s;
      return tool === "computer"
        ? describeComputerAction(input)
        : joined(tool, describeChromeCall(tool, input).summary);
    });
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

/** Fields a call's input carries that say nothing about what it does. */
const PLUMBING = new Set(["tabId", "action_summary"]);

/** A tool the table does not know: its input's first short text field. */
function fallback(i: Input): BrowserCallView {
  for (const [key, value] of Object.entries(i)) {
    if (PLUMBING.has(key)) continue;
    if (typeof value === "string" && value.trim() !== "" && value.length < 200)
      return { summary: firstLine(value), url: webUrl(value) };
  }
  return { summary: "" };
}

export function describeChromeCall(
  tool: string,
  input: Input,
): BrowserCallView {
  const row = TABLE[tool];
  return row ? row(input) : fallback(input);
}

/** One of the user's Chrome tabs, as a Chrome result's tab context lists it. */
export interface ChromeTab {
  id: number;
  title: string;
  url: string;
}

/** What a Chrome tool answered: its own text, and the tabs it listed. */
export interface ChromeResult {
  /** The tool's own answer, the tab context and harness reminders cut off. */
  text: string;
  /** The tabs the answer's tab context lists; empty when it lists none. */
  tabs: ChromeTab[];
}

const TAB_CONTEXT = "\n\nTab Context:";
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
const TAB_LINE = /^\s*•\s*tabId (\d+): "(.*)" \("(.*)"\)\s*$/;

/**
 * Split a Chrome tool's result text: every answer ends with the same tab
 * context (`- Available tabs:` and a `• tabId N: "title" ("url")` line each),
 * and often a harness reminder to batch — neither is the answer.
 */
export function readChromeResult(content: string): ChromeResult {
  const clean = content.replace(REMINDER, "");
  const at = clean.indexOf(TAB_CONTEXT);
  const text = (at < 0 ? clean : clean.slice(0, at)).trim();
  const tabs: ChromeTab[] = [];
  if (at >= 0) {
    for (const line of clean.slice(at).split("\n")) {
      const m = TAB_LINE.exec(line);
      if (m) tabs.push({ id: Number(m[1]), title: m[2]!, url: m[3]! });
    }
  }
  return { text, tabs };
}
