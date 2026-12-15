import { describe, expect, test } from "bun:test";
import {
  parseUiContext,
  serializeUiContext,
  UI_CONTEXT_RE,
  withoutUiContextUrl,
  type UiContextMeta,
  type UiContextProvenance,
} from "./token";

function roundTrip(
  meta: UiContextMeta,
  provenance: UiContextProvenance = "picked",
): UiContextMeta | null {
  const tag = serializeUiContext(meta, provenance);
  const re = new RegExp(UI_CONTEXT_RE.source, UI_CONTEXT_RE.flags);
  const match = re.exec(tag);
  expect(match).not.toBeNull();
  return parseUiContext(match![0]);
}

test("round-trips the full lineage path through serialize/parse", () => {
  const meta: UiContextMeta = {
    url: "https://x.localhost:9000/tasks",
    pluginId: "improve/element-picker",
    slotId: "ActionBar.Item",
    contributionId: "improve/element-picker:element-picker",
    path: "tasks/tasks-core#pane:tasks-root[column 1 of 2] > improve/element-picker@ActionBar.Item",
    element: "button — Improve this app",
    selector: "div#root>header>button",
    source: "plugins/foo/web/components/bar.tsx:42",
    owner:
      "LaunchControl@plugins/primitives/plugins/launch/web/components/launch-control.tsx:197",
  };
  expect(roundTrip(meta)).toEqual(meta);
});

test("owner (`Name@file:line`, with @ : /) survives serialize/parse", () => {
  const meta: UiContextMeta = {
    url: "u",
    element: "button — Opus 4.8",
    owner: "LaunchControl@plugins/a/b/launch-control.tsx:197",
  };
  expect(roundTrip(meta)?.owner).toBe(meta.owner);
});

test("round-trips a crash-provenance tag through its own body tag", () => {
  const meta: UiContextMeta = {
    url: "https://x.localhost:9000/agents",
    pluginId: "tasks/task-header",
    path: "apps/agent-manager/shell@Apps.App > tasks/tasks-core#pane:tasks-root[column 1 of 2] > tasks/task-header@TaskDetail.Section",
    element: "TaskDetail.Section",
  };
  const parsed = roundTrip(meta, "crash");
  expect(parsed?.path).toBe(meta.path);
  expect(parsed?.element).toBe(meta.element);
  expect(parsed).toEqual(meta);
});

test("crash and picked provenances emit distinct hints and body tags", () => {
  const meta: UiContextMeta = { url: "u", element: "div — X" };
  const crash = serializeUiContext(meta, "crash");
  const picked = serializeUiContext(meta, "picked");
  expect(crash).toContain("<crash-site>div — X</crash-site>");
  expect(crash).toContain("A React error boundary caught a crash here.");
  expect(picked).toContain("<picked-content>div — X</picked-content>");
  expect(picked).toContain("The user pointed at this element");
  // Each provenance's body parses back to the same element — the parser matches
  // across every registered body tag, not just the picker's.
  expect(parseUiContext(crash)?.element).toBe("div — X");
  expect(parseUiContext(picked)?.element).toBe("div — X");
});

test("path containing `>` does not break the tag regex", () => {
  const tag = serializeUiContext(
    {
      url: "u",
      path: "a@S1 > b@S2",
      element: "button",
      selector: "div>div>div",
    },
    "picked",
  );
  // A single tag is matched whole despite the inner `>` chars in attributes and
  // the `<` chars from the nested <hint>/<picked-content> body tags.
  const matches = tag.match(UI_CONTEXT_RE);
  expect(matches).toHaveLength(1);
});

test("splits the constant hint from the per-pick content in the body", () => {
  const tag = serializeUiContext(
    { url: "u", element: "div — My label" },
    "picked",
  );
  expect(tag).toBe(
    `<ui-context url="u">` +
      `<hint>The user pointed at this element in the live app using the element-picker inspector; it is the UI element their request refers to.</hint>` +
      `<picked-content>div — My label</picked-content>` +
      `</ui-context>`,
  );
});

test("parses legacy flat-body tags (pre <hint>/<picked-content> split)", () => {
  const legacy = `<ui-context url="u">The user pointed at this element in the live app using the element-picker inspector; it is the UI element their request refers to. Picked element: div — Old label</ui-context>`;
  const re = new RegExp(UI_CONTEXT_RE.source, UI_CONTEXT_RE.flags);
  const match = re.exec(legacy);
  expect(match).not.toBeNull();
  expect(parseUiContext(match![0])).toEqual({
    url: "u",
    element: "div — Old label",
  });
});

describe("withoutUiContextUrl", () => {
  const meta = {
    url: "https://app.example/a?b=c",
    element: "button — Save",
    selector: "main>button",
    source: "x/save.tsx:7",
  };

  test("drops the url attribute and keeps every other coordinate and the label", () => {
    const tag = withoutUiContextUrl(serializeUiContext(meta, "picked"));
    expect(tag).not.toContain("app.example");
    expect(tag).not.toContain("url=");
    expect(tag).toContain('selector="main>button"');
    expect(tag).toContain('source="x/save.tsx:7"');
    expect(tag).toContain("button — Save");
  });

  test("drops the record id too, keeping its title", () => {
    const tag = withoutUiContextUrl(
      serializeUiContext(
        { ...meta, record: "mail.inbox:thr-42", recordTitle: "Invoice" },
        "picked",
      ),
    );
    expect(tag).not.toContain("thr-42");
    expect(tag).toContain('record-title="Invoice"');
  });

  test("record and record-title parse apart", () => {
    const parsed = parseUiContext(
      serializeUiContext({ ...meta, recordTitle: "Invoice" }, "picked"),
    );
    expect(parsed?.record).toBeUndefined();
    expect(parsed?.recordTitle).toBe("Invoice");
  });

  test("leaves text without a tag alone", () => {
    expect(withoutUiContextUrl('plain url="x"')).toBe('plain url="x"');
  });
});

describe("an element picked inside an embedded document", () => {
  const frame: UiContextMeta = {
    url: "http://equin.localhost:8700/agents/proto/proto-1",
    path: "apps.prototypes.canvas#pane:prototypes-detail[column 2 of 2]",
    element: "iframe — Talk deck",
    owner: "PrototypeFrame@plugins/x/prototype-frame.tsx:220",
    inFrame: {
      document: "proto-1?pane=floating&accent=#7c5cff#bcc-warning",
      element: "button — Next slide",
      selector: "main>section:nth-of-type(3)>nav>button",
    },
  };

  test("round-trips, as ONE token", () => {
    const tag = serializeUiContext(frame, "picked");
    expect(tag.match(UI_CONTEXT_RE)).toHaveLength(1);
    expect(roundTrip(frame)).toEqual(frame);
  });

  test("a raw fragment round-trips", () => {
    const withFragment: UiContextMeta = {
      ...frame,
      inFrame: { ...frame.inFrame!, document: "proto-1", fragment: "#m=q6" },
    };
    expect(roundTrip(withFragment)).toEqual(withFragment);
  });

  test("the inner selector and body never read as the outer ones", () => {
    const parsed = roundTrip(frame);
    // The outer tag carries no selector: the inner one must not fill it.
    expect(parsed?.selector).toBeUndefined();
    expect(parsed?.element).toBe("iframe — Talk deck");
  });

  test("the hint says where the element is", () => {
    expect(serializeUiContext(frame, "picked")).toContain(
      "nested in-frame part",
    );
    expect(
      serializeUiContext({ ...frame, inFrame: undefined }, "picked"),
    ).not.toContain("in-frame");
  });

  test("withoutUiContextUrl drops the embedded document's address too", () => {
    const tag = withoutUiContextUrl(serializeUiContext(frame, "picked"));
    expect(tag).not.toContain("proto-1?");
    expect(tag).toContain('selector="main>section');
  });
});
