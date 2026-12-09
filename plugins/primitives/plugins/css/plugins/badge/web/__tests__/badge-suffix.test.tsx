import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Badge } from "../internal/badge";

afterEach(cleanup);

// task-1796854680-4yrpoe: words after the label (a count) stand on the
// label's baseline; graphic marks (a dot) stay centred. jsdom lays nothing
// out, so this pins the structure that decides it: the suffix's own element
// is in the label's baseline group (a `contents` wrapper with
// `*:self-baseline`), and the trailing mark is not.
describe("Badge — suffix is words on the label's baseline", () => {
  it("puts the caller's suffix element in the baseline group", () => {
    const { container } = render(
      <Badge
        suffix={<span data-testid="count">15</span>}
        trailing={<span data-testid="dot" />}
      >
        All
      </Badge>,
    );
    const count = container.querySelector('[data-testid="count"]')!;
    expect(count.parentElement!.className).toContain("contents");
    expect(count.parentElement!.className).toContain("*:self-baseline");
    const dot = container.querySelector('[data-testid="dot"]')!;
    expect(dot.parentElement!.className).toContain("items-center");
  });

  it("wraps bare words, which an anonymous flex item cannot align", () => {
    const { container } = render(<Badge suffix={7}>Mine</Badge>);
    const wrapper = container.querySelector('[class*="*:self-baseline"]')!;
    expect(wrapper.firstElementChild?.tagName).toBe("SPAN");
    expect(wrapper.textContent).toBe("7");
  });

  it("wraps a fragment too: its bare words would be centred", () => {
    const { container } = render(<Badge suffix={<>{3} more</>}>Rows</Badge>);
    const wrapper = container.querySelector('[class*="*:self-baseline"]')!;
    expect(wrapper.children).toHaveLength(1);
    expect(wrapper.firstElementChild?.textContent).toBe("3 more");
  });

  it("draws no wrapper without a suffix (no gap taken)", () => {
    const { container } = render(<Badge>All</Badge>);
    expect(container.querySelector('[class*="*:self-baseline"]')).toBeNull();
  });
});
