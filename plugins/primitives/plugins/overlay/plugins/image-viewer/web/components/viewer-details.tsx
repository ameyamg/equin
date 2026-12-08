import type { ReactNode } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Pin } from "@plugins/primitives/plugins/css/plugins/pin/web";
import { Rigid } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { CHROME_TOP, DETAILS_WIDTH } from "../../core";
import { CHROME_FADE, PANEL } from "./viewer-chrome";

/**
 * Marks the details panel as the caller's keyboard: a key pressed inside it
 * (but Esc and Tab) never reaches the viewer's keys — a radio group's arrows,
 * a letter typed anywhere in it.
 */
export const KEY_BOUNDARY = "data-viewer-key-boundary";

/**
 * The details panel's box: below the top bar, down to the bottom edge, its
 * body scrolling inside the viewer's floating-panel surface.
 *
 * - `docked` — a column of its own at the right of the window, beside the
 *   stage (the stage narrows, so the image refits into the room left of it
 *   and never sits under the panel);
 * - otherwise — over the image at the right edge, as tall as its body (a
 *   window too narrow to give the image and the panel a column each).
 */
export function DetailsPanel({
  label,
  docked,
  children,
}: {
  label: string;
  docked: boolean;
  children: ReactNode;
}) {
  // Docked, the panel fills its column. Over the image it is as tall as its
  // body (at most the column), and the rest of the column lets clicks through
  // to the image and the bottom bar under it.
  const body = (
    <Scroll
      data-viewer-chrome
      className={cn(
        PANEL,
        "pointer-events-auto p-lg",
        docked ? "h-full" : "max-h-full",
      )}
    >
      <Stack gap="lg">{children}</Stack>
    </Scroll>
  );
  const box = {
    "aria-label": label,
    [KEY_BOUNDARY]: "",
    style: { width: DETAILS_WIDTH, paddingTop: CHROME_TOP },
  };
  return docked ? (
    // Fades with the rest of the chrome: in after the open, out on close and
    // while zoomed and idle (its hover or focus keeps the controls up, as any
    // group's). Faded, it keeps its column: the stage does not resize and
    // refit under a zoomed image just because the pointer rested.
    <Rigid
      as="aside"
      {...box}
      className={cn(CHROME_FADE, "h-full max-w-full pr-md pb-md")}
    >
      {body}
    </Rigid>
  ) : (
    <Pin
      as="aside"
      to="right"
      stretch
      decorative
      {...box}
      className={cn(CHROME_FADE, "max-w-full pr-md pb-md")}
    >
      {body}
    </Pin>
  );
}

/** A titled part of a details body: "Prompt", "Settings". */
export function ViewerDetailsSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Stack as="section" gap="xs">
      <Text variant="caption" tone="muted">
        {title}
      </Text>
      {children}
    </Stack>
  );
}

/** One short fact of a details body on one line: its label left, its value
 *  right (ellipsized when it runs out of room). */
export function ViewerDetailsRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Line className="gap-md">
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Fill />
      <Text variant="code">{children}</Text>
    </Line>
  );
}
