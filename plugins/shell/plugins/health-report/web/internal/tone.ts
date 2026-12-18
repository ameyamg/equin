import type { ClassName } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { STATUS_TONE_TEXT } from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import type { StatusTone } from "@plugins/primitives/plugins/css/plugins/badge/web";
import type { HealthLevel, HealthState, RowLevel } from "../../core";

/**
 * What each level means, as a status tone (`status-dot`'s vocabulary) — the
 * dot's paint and a needs-a-look summary's colour derive from it. `info` is
 * `neutral`: worth knowing, but neither a problem nor work running, so it
 * wears no status colour — unless it is transitioning (a deploy under way),
 * which is work running right now: `live` (see `dotTone`).
 */
export const LEVEL_TONE: Record<HealthLevel, StatusTone> = {
  ok: "success",
  info: "neutral",
  attention: "attention",
  critical: "failed",
  unknown: "neutral",
};

/**
 * The tone a level's dot wears: its `LEVEL_TONE`, except an `info` row that is
 * transitioning — work in progress — which is `live`.
 */
export function dotTone(
  level: HealthLevel,
  transitioning: boolean,
): StatusTone {
  return level === "info" && transitioning ? "live" : LEVEL_TONE[level];
}

/**
 * The colour of the halo the bar's dot wears (`<Halo spread={3}>`, css/halo):
 * its own tone at 18%, so the one always-visible mark in the action bar reads
 * as a lit status light rather than a speck. Keyed by the dot's tone, so the
 * halo cannot disagree with the dot. Not-known-yet is not a status yet: its
 * halo keeps its room but is transparent (`HealthDot`). The report's own rows
 * draw the plain dot.
 */
export const DOT_HALO_CLASS: Record<StatusTone, ClassName> = {
  live: cn("outline-info/18"),
  attention: cn("outline-warning/18"),
  success: cn("outline-success/18"),
  failed: cn("outline-destructive/18"),
  neutral: cn("outline-muted-foreground/18"),
  faint: cn("outline-muted-foreground/18"),
};

/** Summary text colour: only a row that needs a look is tinted (an `info` row's dot says it; its words stay quiet). */
export const SUMMARY_CLASS: Record<RowLevel, ClassName> = {
  ok: cn("text-muted-foreground"),
  info: cn("text-muted-foreground"),
  attention: cn(STATUS_TONE_TEXT[LEVEL_TONE.attention]),
  critical: cn(STATUS_TONE_TEXT[LEVEL_TONE.critical]),
  unknown: cn("text-muted-foreground"),
  "not-applicable": cn("text-muted-foreground"),
  absent: cn("text-muted-foreground"),
};

/**
 * The button's tint while some row needs a look: the count's text colour and a
 * tinted hover / expanded fill, overriding the ghost button's neutral hover
 * (tailwind-merge keeps the later class). No border and no resting fill — the
 * button sits flat in the action bar like every other control, so the dot and
 * its count are what carry the alarm, not an outlined pill inside the bar.
 */
export const BUTTON_TINT_CLASS: Record<
  Exclude<HealthState, "ok" | "info">,
  ClassName
> = {
  attention: cn(
    "text-warning hover:bg-warning/15 hover:text-warning aria-expanded:bg-warning/15 aria-expanded:text-warning",
  ),
  critical: cn(
    "text-destructive hover:bg-destructive/15 hover:text-destructive aria-expanded:bg-destructive/15 aria-expanded:text-destructive",
  ),
};
