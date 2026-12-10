import { afterEach, expect, it } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { useMemo, useState, type ReactNode } from "react";
import { parseUiContext, serializeUiContext } from "../../core";
import { collectMeta } from "../internal/collect-meta";
import { collectRecord, useRecordScope } from "../internal/record";

afterEach(cleanup);

const TITLES: Record<string, string> = { chord: "Chord", mail: "Mail" };

function Scope(props: { kind: string; children: ReactNode }): ReactNode {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const scope = useMemo(
    () => ({
      kind: props.kind,
      describe: (key: string, row: Element) =>
        row.hasAttribute("data-page-placeholder")
          ? null
          : TITLES[key] === undefined
            ? {}
            : { title: TITLES[key] },
    }),
    [props.kind],
  );
  useRecordScope(el, scope);
  return <div ref={setEl}>{props.children}</div>;
}

it("a nameless node inside a row is tagged with the row's record", () => {
  const { getByTestId } = render(
    <Scope kind="home.apps">
      <div data-row-key="chord">
        <span aria-hidden>
          <span data-testid="avatar" />
        </span>
        <span>Chord</span>
      </div>
    </Scope>,
  );
  const el = getByTestId("avatar");
  expect(collectRecord(el)).toEqual({
    kind: "home.apps",
    key: "chord",
    title: "Chord",
  });
  const meta = collectMeta(el);
  expect(meta.record).toBe("home.apps:chord");
  expect(meta.recordTitle).toBe("Chord");
  // The token carries it, and parses back.
  const tag = serializeUiContext(meta, "picked");
  expect(tag).toContain('record="home.apps:chord"');
  expect(tag).toContain('record-title="Chord"');
  expect(parseUiContext(tag)).toMatchObject({
    record: "home.apps:chord",
    recordTitle: "Chord",
  });
});

it("the innermost scope describes a row of a nested list", () => {
  const { getByTestId } = render(
    <Scope kind="outer">
      <div data-row-key="mail">
        <Scope kind="inner">
          <div data-row-key="chord">
            <i data-testid="inner" />
          </div>
        </Scope>
        <i data-testid="outer" />
      </div>
    </Scope>,
  );
  expect(collectRecord(getByTestId("inner"))).toMatchObject({
    kind: "inner",
    key: "chord",
  });
  expect(collectRecord(getByTestId("outer"))).toMatchObject({
    kind: "outer",
    key: "mail",
    title: "Mail",
  });
});

it("no record outside a row, outside a scope, or on a placeholder", () => {
  const { getByTestId } = render(
    <>
      <Scope kind="k">
        <i data-testid="bare" />
        <div data-row-key="p1" data-page-placeholder="">
          <i data-testid="placeholder" />
        </div>
        <div data-row-key="unknown">
          <i data-testid="untitled" />
        </div>
      </Scope>
      <div data-row-key="chord">
        <i data-testid="unscoped" />
      </div>
    </>,
  );
  expect(collectRecord(getByTestId("bare"))).toBeUndefined();
  expect(collectRecord(getByTestId("placeholder"))).toBeUndefined();
  expect(collectRecord(getByTestId("unscoped"))).toBeUndefined();
  expect(collectRecord(getByTestId("untitled"))).toEqual({
    kind: "k",
    key: "unknown",
  });
});

it("an unmounted scope no longer describes its rows", () => {
  const row = document.createElement("div");
  const { unmount, container } = render(
    <Scope kind="k">
      <span />
    </Scope>,
  );
  const host = container.firstElementChild!;
  row.setAttribute("data-row-key", "chord");
  host.appendChild(row);
  expect(collectRecord(row)?.kind).toBe("k");
  host.removeChild(row);
  unmount();
  host.appendChild(row);
  expect(collectRecord(row)).toBeUndefined();
});

it("a row its scope does not recognise is walked past to the row around it", () => {
  const { getByTestId } = render(
    <Scope kind="home.apps">
      <div data-row-key="mail">
        <div data-row-key="p1" data-page-placeholder="">
          <i data-testid="inside" />
        </div>
      </div>
    </Scope>,
  );
  expect(collectRecord(getByTestId("inside"))).toEqual({
    kind: "home.apps",
    key: "mail",
    title: "Mail",
  });
});
