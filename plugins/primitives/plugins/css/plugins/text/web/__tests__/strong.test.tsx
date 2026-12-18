import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ControlSizeProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text, type TextVariant } from "../index";

afterEach(cleanup);

const el = () => document.querySelector<HTMLElement>('[data-testid="t"]')!;

// `strong` draws the role's strong step (the theme's `fontWeight<Role>Strong`)
// — the only weight option `<Text>` has; the eyebrow's tracking is its token.
describe("Text strong and eyebrow", () => {
  it("adds the role's strong weight class, base and compact", () => {
    render(
      <Text variant="label" strong data-testid="t">
        Station
      </Text>,
    );
    expect(el().classList.contains("font-label-strong")).toBe(true);
    cleanup();
    render(
      <ControlSizeProvider size="xs">
        <Text variant="tag" strong data-testid="t">
          3
        </Text>
      </ControlSizeProvider>,
    );
    expect(el().classList.contains("text-tag-compact")).toBe(true);
    expect(el().classList.contains("font-tag-strong")).toBe(true);
  });

  it("draws no strong class without strong, and takes any variant value", () => {
    const variant: TextVariant = "label";
    render(
      <Text variant={variant} data-testid="t">
        Row
      </Text>,
    );
    expect(el().classList.contains("font-label-strong")).toBe(false);
  });

  it("refuses strong on a role without a strong step", () => {
    render(
      // @ts-expect-error — heading has no strong step; its weight is fontWeightHeading.
      <Text variant="heading" strong data-testid="t">
        Section
      </Text>,
    );
    expect(el().className).not.toContain("strong");
  });

  it("tracks the eyebrow by its token, not tracking-wide", () => {
    render(
      <Text variant="eyebrow" data-testid="t">
        Your folder
      </Text>,
    );
    expect(el().classList.contains("tracking-eyebrow")).toBe(true);
    expect(el().classList.contains("tracking-wide")).toBe(false);
  });
});

describe("Text eyebrow tracking override", () => {
  it("lets a caller's own tracking class replace the eyebrow's", () => {
    render(
      <Text variant="eyebrow" className="tracking-wider" data-testid="t">
        Lanes
      </Text>,
    );
    expect(el().classList.contains("tracking-wider")).toBe(true);
    expect(el().classList.contains("tracking-eyebrow")).toBe(false);
  });

  it("takes strong as a boolean on a strong role", () => {
    const current: boolean = Math.random() > 2;
    render(
      <Text variant="label" strong={current} data-testid="t">
        Row
      </Text>,
    );
    expect(el().classList.contains("font-label-strong")).toBe(false);
  });
});
