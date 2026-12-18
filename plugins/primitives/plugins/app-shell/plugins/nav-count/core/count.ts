/**
 * How a count reads, as data — the theme decides what each looks like:
 *
 * - `plain` — a quiet number (sidebar-metrics / sidebar-palette
 *   `sidebarCount…`; default: faint compact type).
 * - `attention` — a number that asks for action (an inbox waiting to be
 *   filed, tasks waiting in a backlog): `sidebarCountAttention…`, whose
 *   defaults are the plain count's, so the tone changes nothing until a
 *   theme highlights it (an accent pill).
 * - `live` — how many things are running right now: a live status dot
 *   before a plain number.
 */
export const COUNT_TONES = ["plain", "attention", "live"] as const;
export type CountTone = (typeof COUNT_TONES)[number];

/** One count: its number, its tone (default `plain`) and what it counts, in words (its tooltip). */
export interface Count {
  readonly n: number;
  readonly tone?: CountTone;
  readonly label?: string;
}

/**
 * What a row hands the shell to draw at its end: one plain number, one
 * count, or several in order (none — an empty list — draws nothing: a row
 * with nothing to say, an inbox at zero).
 */
export type Counts = number | Count | readonly Count[];
