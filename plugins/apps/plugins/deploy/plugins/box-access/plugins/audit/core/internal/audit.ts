import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { byteSizeField } from "@plugins/fields/plugins/byte-size/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { durationField } from "@plugins/fields/plugins/duration/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { liveValue, rowKind } from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { SshFailureKindSchema } from "@plugins/infra/plugins/ssh/core";

/**
 * The journal entries one read asks the box for: the newest this many
 * `equin-inspect` and `equin-window` entries together (a start and an end per
 * command). The box's journald retention is the window's other bound.
 */
export const AUDIT_ENTRY_LIMIT = 1000;

/** At most this many commands in one read (each has a start entry). */
export const AUDIT_COMMAND_MAX = AUDIT_ENTRY_LIMIT;

/** A command's text is cut past this many characters (`commandCut`). */
export const AUDIT_COMMAND_TEXT_MAX = 4000;

/**
 * The conversation field this tab's own reads carry on the box: the tab reads
 * the journal with the inspect key, so each read is itself an audited command.
 * Shown, never hidden — any caller can claim any attribution, so hiding a
 * marker would let a command hide behind it.
 */
export const AGENT_ACCESS_TAB_ATTRIBUTION = "deploy-app-agent-access";

/**
 * The conversation a query row carries when no session claims it:
 * `inspect-sql` ran outside an inspect-key session (converge's self-test
 * probes run through systemd-run, not the key).
 */
export const AUDIT_NO_SESSION = "no-session";

/**
 * The conversation a query row carries when its session's start entry is
 * older than the read's window (its run or scope names one).
 */
export const AUDIT_START_UNREAD = "start-not-read";

/**
 * What the audit holds of the SQL a command ran: `recorded` (the box's
 * `inspect-sql` journaled each query, shown in `sql`), `not-recorded` (the
 * command ran `inspect-sql` on a box whose scripts predate the query audit),
 * `missing` (a current box's command names `inspect-sql` and no query entry
 * joined it: sudo refused, the SQL was refused before its entry, or the entry
 * was lost), `none` (no `inspect-sql` call).
 */
export const AUDIT_SQL_STATES = [
  "none",
  "recorded",
  "not-recorded",
  "missing",
] as const;
export type AuditSqlState = (typeof AUDIT_SQL_STATES)[number];

/** How a command ended, as its start and end entries tell. */
export const AUDIT_OUTCOMES = [
  "ok",
  "failed",
  "killed",
  "no-end",
  "query-only",
  "refused",
] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

/**
 * Who wrote a command's entries, by journald's `_UID` (set from the sender's
 * credentials, never by the sender): the account tier 1's scripts write as
 * (`inspect`), the accounts a window's scripts write as (`window`: root for
 * `window-gate`, the site's tier-2 account or root for the end, a run user for
 * a query), or another account on the box — any account can write
 * `SYSLOG_IDENTIFIER=equin-inspect` or `equin-window`, so such a row is shown,
 * flagged, never dropped.
 */
export const AUDIT_WRITERS = ["inspect", "window", "other"] as const;

/** The access tiers a command ran at: 1 read-only (`equin-inspect`), 2 a site's window, 3 a root window. */
export const AUDIT_TIERS = ["1", "2", "3"] as const;
export type AuditTier = (typeof AUDIT_TIERS)[number];

/** One command as the box recorded it: its start entry, and its end entry when one was found. */
export const AuditCommandSchema = z.object({
  /** The start entry's journal cursor: unique on the box. */
  id: z.string(),
  startedAtMs: z.number(),
  /**
   * The box's run id (`INSPECT_RUN`) its entries share; null on entries from a
   * box whose scripts predate it (paired by session then).
   */
  run: z.string().nullable(),
  /** 1 for `equin-inspect`'s commands; 2 or 3 for a window's (`WINDOW_TIER`). */
  tier: z.enum(AUDIT_TIERS),
  /** The window's grant (`pgr-…`, `WINDOW_GRANT`); null at tier 1, or a refusal naming none. */
  grant: z.string().nullable(),
  /** `INSPECT_CONVERSATION` / `WINDOW_CONVERSATION`: a conversation id, `-` (no agent session), `unattributed` (a raw ssh with the key), {@link AGENT_ACCESS_TAB_ATTRIBUTION}, {@link AUDIT_NO_SESSION} or {@link AUDIT_START_UNREAD}. */
  conversation: z.string(),
  /** What ran; for a `refused` row, the gate's reason (nothing ran). */
  command: z.string(),
  commandCut: z.boolean(),
  sha256: z.string(),
  sqlState: z.enum(AUDIT_SQL_STATES),
  /**
   * Each query `inspect-sql` ran in this session, in order, blank-line
   * separated; null unless `recorded`. A query entry no run user wrote (any
   * account can write one) is kept, prefixed with who wrote it.
   */
  sql: z.string().nullable(),
  sqlCut: z.boolean(),
  writer: z.enum(AUDIT_WRITERS),
  /** The start entry's `_UID`; null when the box sent none. */
  writerUid: z.string().nullable(),
  outcome: z.enum(AUDIT_OUTCOMES),
  exitCode: z.number().int().nullable(),
  durationMs: z.number().nullable(),
  stdoutBytes: z.number().nullable(),
});
export type AuditCommand = z.infer<typeof AuditCommandSchema>;

/** Why the box's audit could not be read. */
export const AUDIT_UNREADABLE_REASONS = [
  "stand-in",
  "server-missing",
  "host-unpinned",
  "no-inspect-key",
  "ssh-failed",
  "no-exit-trailer",
  "journal-failed",
] as const;

export const AgentAccessAuditSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("read"),
    serverName: z.string(),
    readAtMs: z.number(),
    /** Newest first. */
    commands: cappedList(AuditCommandSchema, { max: AUDIT_COMMAND_MAX }),
    /** The read hit {@link AUDIT_ENTRY_LIMIT}: the box holds older entries than these. */
    windowFull: z.boolean(),
    /** Entries the read skipped: JSON of no journal entry's shape. */
    skippedEntries: z.number().int(),
    /** The oldest entry the box returned, or null when it returned none. */
    oldestAtMs: z.number().nullable(),
  }),
  z.object({
    kind: z.literal("unreadable"),
    reason: z.enum(AUDIT_UNREADABLE_REASONS),
    sshFailure: SshFailureKindSchema.nullable(),
    message: z.string(),
  }),
]);
export type AgentAccessAudit = z.infer<typeof AgentAccessAuditSchema>;

/**
 * The commands agents ran on a server's box — as `equin-inspect` and inside
 * the windows the user opened — read from the box's journal itself when a
 * reader asks: on mount and on Refresh (`refresh()`). Keyed by server, not by
 * site: the journal is the machine's, and a server enrolled with `./equin box
 * enroll` hosts no site at all (a site's tab passes its deployment's server). The box is the record (design §4): no local copy
 * that could disagree with it, and no change signal reaches this computer
 * from the box's journal, so nothing is pushed.
 */
export const agentAccessAudit = liveValue("deploy.box-access.audit", {
  schema: AgentAccessAuditSchema,
  params: ["serverId"],
  load: "snapshot",
});

/** A command as a row of the tab's DataView (rows assembled in the browser from {@link agentAccessAudit}). */
export const auditCommandRow = rowKind("deploy.box-access.audit-command", {
  fields: {
    startedAt: dateField({ label: "Started" }),
    command: textField({ label: "Command", primary: true }),
    sql: nullable(textField({ label: "SQL" })),
    conversation: textField({ label: "Conversation" }),
    outcome: enumTextField(AUDIT_OUTCOMES, {
      label: "Outcome",
      options: {
        ok: { label: "Exit 0", variant: "success", quiet: true },
        failed: { label: "Non-zero exit", variant: "attention" },
        killed: {
          label: "Killed",
          variant: "failed",
          hint: "Killed at the per-command time limit (exit 124 or 137)",
        },
        refused: {
          label: "Refused",
          variant: "attention",
          hint: "The server's window-gate refused it (the reason is in its command column): nothing ran",
        },
        "query-only": {
          label: "Query only",
          variant: "faint",
          hint: "A query with no command of its own in this read: run outside an inspect-key session, or its session started before the oldest entry read",
        },
        "no-end": {
          label: "No end entry",
          variant: "faint",
          hint: "Still running when the box was read (this tab's own read always is), or its end entry was not written",
        },
      },
    }),
    tier: enumTextField(AUDIT_TIERS, {
      label: "Tier",
      options: {
        "1": {
          label: "Read-only",
          quiet: true,
          hint: "Tier 1: the read-only account equin-inspect, always open",
        },
        "2": {
          label: "Site",
          variant: "attention",
          hint: "Tier 2: a window the user opened with a passkey, as the site's run user",
        },
        "3": {
          label: "Root",
          variant: "failed",
          hint: "Tier 3: a window the user opened with a passkey, as root",
        },
      },
    }),
    grant: nullable(textField({ label: "Window" })),
    writer: enumTextField(AUDIT_WRITERS, {
      label: "Written by",
      options: {
        inspect: {
          label: "Inspect key",
          quiet: true,
          hint: "Written by equin-inspect, or by a site's run user for a query (inspect-sql runs as one)",
        },
        window: {
          label: "Window",
          quiet: true,
          hint: "Written by the accounts a window's scripts run as: root for window-gate's entries, the site's tier-2 account (or root at tier 3) for the end, a site's run user for a query",
        },
        other: {
          label: "Another account",
          variant: "failed",
          hint: "journald says another account on the server wrote one of this command's entries (its _UID is not the one its scripts write as): not what the inspect key or the window ran",
        },
      },
    }),
    exitCode: nullable(intField({ label: "Exit code" })),
    durationMs: nullable(durationField({ label: "Duration" })),
    stdoutBytes: nullable(byteSizeField({ label: "Output" })),
  },
  carry: {
    fields: {
      id: textField(),
      commandCut: boolField(),
      sha256: textField(),
      run: nullable(textField()),
      sqlState: enumTextField(AUDIT_SQL_STATES),
      sqlCut: boolField(),
      writerUid: nullable(textField()),
    },
  },
  id: "id",
});
