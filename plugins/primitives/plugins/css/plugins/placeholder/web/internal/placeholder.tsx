import type { ReactNode } from "react";
import {
  Button,
  cn,
  ControlSizeProvider,
  railCellProps,
  type ControlSize,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";

const errorIcon = symbol("error");

/** What a failed state offers to do about it: Retry, Reload, Remove rule. */
export interface PlaceholderAction {
  label: string;
  run: () => Promise<void> | void;
}

export interface PlaceholderProps {
  children: ReactNode;
  tone?: "muted" | "error";
  /**
   * An error's remedy, drawn by the placeholder itself so that it has a form
   * in every place the failure can be drawn — never a `Button` beside or
   * inside the Placeholder (in an app sidebar's icon rail it would draw its
   * words past the rail). Throws on a muted placeholder.
   */
  action?: PlaceholderAction;
  /**
   * Where the action sits in the full form: after the words, in their line
   * (`inline`, the default — a notice among rows), or centred under them
   * (`stacked` — a failed body standing in for a whole list).
   */
  actionAt?: "inline" | "stacked";
}

/**
 * The error mark, drawn in an app sidebar's icon rail only (`rail:`): what a
 * failure is there. Nothing in the full form.
 */
export function ErrorMarkGlyph() {
  return (
    <span aria-hidden className="hidden rail:contents">
      <Icon icon={errorIcon} className="text-destructive" />
    </span>
  );
}

/**
 * A failure's action as ONE element in both forms: its label in full, the
 * error mark in an app sidebar's icon rail (a rail cell, its label kept for
 * a screen reader) — so a focus on it survives the rail peeking open.
 */
export function ErrorMarkButton(props: {
  action: PlaceholderAction;
  variant: "ghost" | "link";
  size?: ControlSize;
}) {
  const { action, variant, size } = props;
  const button = (
    <Button variant={variant} {...railCellProps} onClick={() => action.run()}>
      <ErrorMarkGlyph />
      <span className="rail:sr-only">{action.label}</span>
    </Button>
  );
  return size === undefined ? (
    button
  ) : (
    <ControlSizeProvider size={size}>{button}</ControlSizeProvider>
  );
}

/**
 * Muted (or error) text standing for a loading, empty or failed state.
 *
 * It declares only its block padding: its inline edge is the region's, like
 * any content (research/2026-11-09-global-surface-owned-inset.md, slice 3).
 * In a padded region it lands on the region's text edge, level with the
 * labels and rows around it; in a row host (a menu body, `Column inset`)
 * `part-at-row-text` moves it one row pad further, onto the rows' TEXT edge
 * (the edge protocol's `--part-text-indent-*`). It never pays the region's
 * inset itself — so a
 * Placeholder with nothing padding it sits flush: give that spot an owner (a
 * region, a pane's `flow` body), never an inset on the Placeholder.
 *
 * An error is drawn in every form a failure can be drawn in: in an app
 * sidebar's icon rail (`rail:`, app-shell's "The icon rail") the whole
 * failure is one rail cell, the error mark — its words kept for a screen
 * reader, its action the mark itself (a click retries) — and the peek, which
 * a hover or a focus opens, shows it in full. So a failed list in a sidebar
 * stays visible in the rail as a mark, never as words past the rail (which
 * the rail's guard would file as a `rail-cell-fault` on top of the failure).
 */
export function Placeholder(props: PlaceholderProps) {
  if (props.tone !== "error") {
    // No flaw: a remedy belongs to a failure; a flat props type is what the
    // callers choosing their tone at run time need.
    if (props.action !== undefined)
      throw new Error('Placeholder: an action is a failure\'s, tone="error"');
    return (
      <div className="part-at-row-text py-sm text-body text-muted-foreground">
        {props.children}
      </div>
    );
  }
  const errorText = "part-at-row-text py-sm text-body text-destructive";
  if (props.action === undefined)
    return (
      <div {...railCellProps} className={errorText}>
        <ErrorMarkGlyph />
        {/* A block: a caller's children may be blocks. */}
        <div className="rail:sr-only">{props.children}</div>
      </div>
    );
  const { children, action } = props;
  if (props.actionAt === "stacked")
    // The words, then the action under them — the whole stack one rail cell.
    return (
      <Stack gap="xs" align="center" {...railCellProps}>
        <div className={cn(errorText, "rail:sr-only")}>{children}</div>
        <ErrorMarkButton action={action} variant="ghost" size="sm" />
      </Stack>
    );
  return (
    <div {...railCellProps} className={errorText}>
      <span className="rail:sr-only">{children}</span>{" "}
      <ErrorMarkButton action={action} variant="ghost" />
    </div>
  );
}
