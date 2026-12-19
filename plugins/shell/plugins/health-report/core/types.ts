import type { IconRef } from "@plugins/ui/plugins/icons/core";
import type { ComponentType } from "react";
import type { Hook } from "@plugins/framework/plugins/hook-value/core";

/**
 * A known verdict about one health check.
 *
 * - `ok` — fine, nothing to say (green).
 * - `info` — fine, but there is something worth knowing (a quiet grey — the
 *   `neutral` status tone: not a problem): a new version waiting, a deploy
 *   under way. Not a problem, so it never counts toward "N need a look" and
 *   never offers a `remedy`; with `transitioning` it is work in progress, so it
 *   pulses in the `live` tone (blue).
 * - `attention` / `critical` — needs a look (amber / red).
 */
export type HealthState = "ok" | "info" | "attention" | "critical";

/**
 * What a status row's `useStatus` hook returns on every render.
 *
 * `unknown` is a state to RENDER (a grey dot), never a stand-in for `ok` — the
 * report must not claim green for something it cannot read. Two flavours:
 *
 * - no `summary` — not known yet (still loading). The dot pulses and the
 *   report says "Checking…", exactly like a row whose probe has not reported.
 * - with a `summary` — known to be unreadable right now ("Unknown while
 *   disconnected", "This check crashed"). The dot is grey and still.
 *
 * `not-applicable` says the check does not apply on this host at all (a
 * machine-only check under a host without the computer): nothing to vouch for,
 * and nothing wrong. It is left out of the merge — it neither greys nor greens
 * the dot — and its row is drawn hollow, last, with `summary` saying why.
 *
 * `absent` says the row has nothing to say on this checkout at all, so it is
 * not drawn (an update row on the repo that has nothing to update from): left
 * out of the merge AND the report. Unlike `not-applicable`, which lists the
 * row hollow with why, it is for a row whose mere presence would be noise.
 *
 * `transitioning` marks a state that is on its way somewhere else (a socket
 * reconnecting): the dot pulses while it is set. Work under way that is not a
 * problem (a deploy, a build, a release publishing) is `info` + transitioning
 * — the one blue pulse. `ok` has no `transitioning`: a green pulse would be a
 * second spelling of the same thing, so it cannot be written.
 *
 * `title` (known states only) is what the row is called in this state, for a
 * row whose state IS its name ("equin is out of date" / "equin is up to
 * date"); unset, the row's own `title`. It is also the report's verdict when
 * this row is the one that needs a look.
 */
export type HealthStatus =
  | { state: "unknown"; summary?: string }
  | { state: "not-applicable"; summary: string }
  // `summary?: never` keeps `status.summary` readable on the whole union.
  | { state: "absent"; summary?: never }
  | {
      state: "ok";
      summary: string;
      title?: string;
      // Work under way is `info` + transitioning, never a pulsing green.
      transitioning?: never;
    }
  | {
      state: "info";
      summary: string;
      title?: string;
      transitioning?: boolean;
      /**
       * A glyph drawn in place of the row's dot, in the level's tone, for a
       * row whose state is a KIND of thing rather than a reading (a window
       * held open: a shield; a request for a Touch ID: a fingerprint). Only
       * the row's own line: the merged dot stays a dot.
       */
      icon?: IconRef;
      /**
       * Marks the dot shows INSTEAD of greying while this row is `info` (a
       * privileged window open): something worth seeing at a glance without
       * opening the report, yet nothing to fix. The dot folds the row as `ok`
       * (`mergeDot`) — the mark already says it, so a grey dot would say it
       * twice — while the row itself is drawn `info` and the verdict names it.
       */
      marks?: readonly HealthMark[];
      /**
       * Set by the report, never by a row: this is an `attention` the user
       * acknowledged (its `acknowledge` key), drawn grey with Undo until its
       * condition changes, while the dot and the verdict fold it as `ok`
       * (`isAcknowledged`). A row returns `attention` + `acknowledge` instead.
       */
      acknowledged?: string;
    }
  | {
      state: "critical";
      summary: string;
      title?: string;
      transitioning?: boolean;
      /** Why it fails: see {@link CausedBy}. */
      causedBy: CausedBy;
    }
  | {
      state: "attention";
      summary: string;
      title?: string;
      transitioning?: boolean;
      /**
       * A glyph drawn in place of the row's dot, in the level's tone, for a
       * row whose state is a KIND of thing rather than a reading (a window
       * held open: a shield; a request for a Touch ID: a fingerprint). Only
       * the row's own line: the merged dot stays a dot.
       */
      icon?: IconRef;
      /**
       * The identity of this condition ("place-photo:warn@2026-12"): the row
       * draws Acknowledge, and once the user acknowledged this exact key the
       * report shows the row as `info` (grey, still listed, not counted) —
       * until the key changes (a worse level, another item, a new period),
       * which raises amber again. Unset: the attention cannot be
       * acknowledged (a breakage the user must fix). `critical` has no such
       * field: it never quiets.
       */
      acknowledge?: string;
      /**
       * Ambient attention: a condition worth seeing in the report but too
       * routine to colour the dot (the machine busy, with the watcher already
       * handling it). The row draws `attention` as usual; the dot treats it as
       * `ok` and shows these marks beside it instead (`mergeDot`). An empty
       * list keeps the dot green and unmarked.
       */
      ambient?: readonly HealthMark[];
      /** Why it needs a look: see {@link CausedBy}. */
      causedBy: CausedBy;
    };

/**
 * A failure that is the row's own: a local breakage, a refusal, a bug — nothing
 * outside the row explains it, so it always counts. Write it as {@link ownFailure}.
 */
export interface OwnFailure {
  cause: null;
  at?: never;
}

/**
 * A failure that happened because of a cause (`HealthReport.Cause`), at `at`
 * (epoch ms) — read off the failure itself (the error's own time), never the
 * time the row rendered. The report folds it while `at` lies inside one of the
 * cause's outages: grey, uncounted, listed under the cause.
 */
export interface CauseFailure {
  /** The `HealthReport.Cause` id. */
  cause: string;
  at: number;
}

/**
 * Why an `attention` / `critical` status fails: its own failure, or a cause's.
 * Required, so a row that goes amber or red has to choose: a failure that
 * talks to an outside host names the internet cause (`unreachableStatus` in
 * `infra/health/internet`), anything else writes {@link ownFailure}.
 */
export type CausedBy = OwnFailure | CauseFailure;

/** One stretch during which a cause held (the machine offline): `to` unset = still ongoing. */
export interface HealthOutage {
  /** Epoch ms. */
  from: number;
  /** Epoch ms; unset while the outage lasts. */
  to?: number;
}

/**
 * What a cause's `useOutages` returns on every render: its recent outages, or
 * not known yet. A failure naming a cause whose outages are pending is itself
 * not known yet (grey, pulsing) — never a red that turns grey a moment later.
 */
export type HealthOutages =
  { state: "pending" } | { state: "ready"; outages: readonly HealthOutage[] };

/**
 * One contribution to `HealthReport.Cause`: something outside every row that
 * makes rows fail (the machine offline). A row names it in its failure's
 * `causedBy`; the report never names one.
 *
 * `useOutages` is called on EVERY render of the report's host, like a row's
 * `useStatus`: read a value that is already resident.
 */
export interface HealthCause {
  /** Stable id rows name in `causedBy.cause` ("internet"). */
  id: string;
  /** What the cause is, as a state ("Offline"): the report says "<label> since 14:02". */
  label: string;
  /** Its mark on the dot while it matters (`wifi_off`). */
  icon: IconRef;
  useOutages: Hook<() => HealthOutages>;
}

/** A cause with its outages read: what the merge folds against. */
export interface CauseTimeline {
  id: string;
  label: string;
  icon: IconRef;
  outages: HealthOutages;
}

/**
 * A cause that matters right now, as the merge found it: an outage ongoing, or
 * one that explains at least one failure. `outage` is the one to name (the
 * ongoing one, else the latest that explains a failure).
 */
export interface ActiveCause {
  id: string;
  label: string;
  icon: IconRef;
  outage: HealthOutage;
  /** How many failures it explains (folded out of the count). */
  explained: number;
}

/** A small icon the dot shows beside it: an ambient attention's (`ambient`) or an info row's (`marks`). */
export interface HealthMark {
  /** Stable within its row: keys the mark. */
  id: string;
  icon: IconRef;
  /** What it says, as the icon's accessible name and tooltip. */
  label: string;
}

/** The merged verdict: the worst known state, or `unknown` when a row cannot vouch for itself. */
export type HealthLevel = HealthState | "unknown";

/** What one row shows: a level, or `not-applicable` / `absent` — which the merge never sees. */
export type RowLevel = HealthLevel | "not-applicable" | "absent";

/** What an info row shows: a title and a one-line summary, never a state. */
export interface HealthInfo {
  title: string;
  summary: string;
}

interface RowCommon {
  /**
   * Stable id, unique across every row. Keys the report's per-row status, and
   * names the row in the slot's reorder layout (its place in the report).
   */
  id: string;
  /**
   * Trailing controls on the row (copy, "Open task", "Open queue"), always
   * visible. Rendered inside an error boundary, at the row's compact density.
   * This is where a row links to the pane that explains it — the report itself
   * never names a contributor's pane.
   */
  actions?: ComponentType;
}

/** What a status row's `glance` is rendered with. */
export interface GlanceProps {
  expanded: boolean;
}

/**
 * A row with a health state. Its state feeds the merged dot.
 *
 * `useStatus` is called on EVERY render of the report's host, open or not —
 * that is what colours the dot while the report is closed. Keep it cheap: read a
 * store or a live resource that is already resident; never start a fetch here.
 */
export interface StatusRow extends RowCommon {
  kind: "status";
  /** The row's name ("Connection", "Job queue"). */
  title: string;
  useStatus: Hook<() => HealthStatus>;
  /**
   * Presentational content under the summary, shown while the report is open
   * (per-class fill bars). It sits inside the row's click target when the row
   * is expandable, so it must hold no controls of its own — put those in
   * `actions`. `expanded` says whether the row's detail is open (always
   * `false` on a row without one), so a glance can show less while collapsed
   * and leave the rest to sit beside its detail.
   */
  glance?: ComponentType<GlanceProps>;
  /**
   * The expandable detail, mounted only while the row is expanded. Its presence
   * is what gives the row a chevron: a row without one cannot be expanded.
   */
  component?: ComponentType;
  /**
   * The control that fixes the row's problem ("Update"), drawn after `actions`
   * only while the row is in `attention` or `critical`. Unlike `actions` it
   * does not keep a row out of the quiet card: while the row is `ok` it is not
   * drawn at all, so a row whose only control is a remedy still folds.
   */
  remedy?: ComponentType;
}

/**
 * A row that says WHERE you are, not how healthy it is (the worktree). It has
 * an icon instead of a dot and structurally cannot move the merged dot: there
 * is no field through which it could declare a state.
 */
export interface InfoRow extends RowCommon {
  kind: "info";
  icon: IconRef;
  /** Called only while the report is open. */
  useInfo: Hook<() => HealthInfo>;
  glance?: never;
  component?: never;
  remedy?: never;
}

/** One item of a row set: a status row of its own, named by its `key`. */
export interface SetItem {
  /**
   * Stable within the set: names the item to the set's `glance` / `component` /
   * `actions` / `remedy` (as `rowKey`) and keys its status (`${setId}/${key}`).
   */
  key: string;
  /** The item's name ("site.example.com"). A known state's `title` overrides it, as on a status row. */
  title: string;
  status: HealthStatus;
}

/**
 * What a row set's `useRows` returns on every render: its items, or why there
 * are none to show yet. Not known yet is a state (`pending`), never an empty
 * list.
 */
export type SetRows =
  | { kind: "pending" }
  | { kind: "error"; summary: string }
  | { kind: "ready"; rows: readonly SetItem[] };

/** What a row set's per-item parts are rendered with: which item. */
export interface SetItemProps {
  rowKey: string;
}

/**
 * A SET of status rows from one contribution: one row per item of a live list
 * (one per deployed site). Each item is drawn and merged as an ordinary status
 * row, where the set sits in the slot order; the parts below are the set's,
 * told which item they are drawn for (`rowKey`) — one component instance per
 * item, so a per-item hook inside them is legal.
 *
 * `useRows` is called on EVERY render of the report's host, like a status
 * row's `useStatus`, and once per set: read ONE value that already holds every
 * item's state. Per-item reads belong in `glance` / `component`, mounted only
 * while the report is open.
 *
 * While `pending` the set is one grey "Checking…" row under `title`; on `error`
 * one grey row with the summary; `ready` with no items draws nothing.
 */
export interface SetRow extends Omit<RowCommon, "actions"> {
  kind: "set";
  /** The set's name, drawn on its one row while pending or failed ("Sites"). */
  title: string;
  useRows: Hook<() => SetRows>;
  /** As a status row's `glance`, per item. */
  glance?: ComponentType<GlanceProps & SetItemProps>;
  /** As a status row's `component`, per item: its presence gives every item a chevron. */
  component?: ComponentType<SetItemProps>;
  /** As a row's `actions`, per item. */
  actions?: ComponentType<SetItemProps>;
  /** As a status row's `remedy`, per item: drawn while that item needs a look. */
  remedy?: ComponentType<SetItemProps>;
  /**
   * Declares that an item of this set in `attention` is a REQUEST: something
   * waiting for the user's answer (a Touch ID), not a reading that went bad.
   * The report then draws those items first, above every other row, together
   * in one attention-washed card — so what blocks an agent is the first thing
   * read, and several at once read as one group. With more than one waiting
   * the card is headed by `title(count)` ("3 requests waiting for Touch ID")
   * and `actions` (a control over all of them: "Deny all"). The set's other
   * items (an `info` one, an `ok` one) stay where the set sits in the layout.
   */
  requests?: SetRequests;
}

/** How a row set's waiting requests are headed: see {@link SetRow.requests}. */
export interface SetRequests {
  /** The card's heading for `count` (> 1) waiting requests. */
  title: (count: number) => string;
  /** Controls over every waiting request, at the end of the heading. */
  actions?: ComponentType;
}

/** One contribution to `HealthReport.Row`. */
export type HealthReportRow = StatusRow | InfoRow | SetRow;

/** The fold of every status row's status — what the dot shows. */
export interface HealthMerge {
  /** Worst state: `critical > attention > unknown > info > ok`. `ok` for zero rows. */
  state: HealthLevel;
  /** Rows in `attention` or `critical`. */
  count: number;
  /** Some row is `transitioning`. */
  transitioning: boolean;
  /** Some row is not known yet (unreported, or `unknown` without a summary). */
  pending: boolean;
  /** The causes that matter now, in contribution order (`ActiveCause`). */
  causes: ActiveCause[];
}

/** What the dot shows: the merge with ambient rows folded as `ok`, and their marks. */
export interface DotMerge extends HealthMerge {
  /** Every ambient attention's and info row's marks, in row order, then each active cause's. */
  marks: HealthMark[];
}
