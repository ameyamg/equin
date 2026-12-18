import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Halo } from "../internal/halo";

afterEach(cleanup);

describe("Halo", () => {
  it("wraps its child in a box reserving the spread, the ring last", () => {
    const { container } = render(
      <Halo spread={3} ringClassName={cn("outline-info/18")} className="ml-1">
        <span data-testid="dot" />
      </Halo>,
    );
    const halo = container.firstElementChild!;
    expect(halo.classList.contains("halo")).toBe(true);
    expect(halo.classList.contains("ml-1")).toBe(true);
    expect(halo.getAttribute("data-spread")).toBe("3");
    expect(halo.getAttribute("data-shape")).toBe("round");
    const child = halo.firstElementChild!;
    const ring = halo.lastElementChild!;
    expect(halo.children).toHaveLength(2);
    expect(child.getAttribute("data-testid")).toBe("dot");
    expect(ring.classList.contains("halo-ring")).toBe(true);
    expect(ring.classList.contains("outline-info/18")).toBe(true);
    expect(ring.getAttribute("aria-hidden")).toBe("true");
    expect(ring.hasAttribute("data-pulse")).toBe(false);
  });

  it("marks a pulsing ring and a square shape", () => {
    const { container } = render(
      <Halo
        spread={2}
        shape="square"
        pulse
        ringClassName={cn("outline-primary")}
      >
        <span />
      </Halo>,
    );
    const halo = container.firstElementChild!;
    expect(halo.getAttribute("data-shape")).toBe("square");
    expect(halo.lastElementChild!.hasAttribute("data-pulse")).toBe(true);
  });

  it("marks a line ringed on its long sides", () => {
    const { container } = render(
      <Halo
        spread={1}
        shape="vertical-line"
        ringClassName={cn("outline-black/25")}
      >
        <span />
      </Halo>,
    );
    expect(container.firstElementChild!.getAttribute("data-shape")).toBe(
      "vertical-line",
    );
  });
});
