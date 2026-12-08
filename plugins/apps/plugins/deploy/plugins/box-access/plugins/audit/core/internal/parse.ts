import { z } from "zod";
import {
  INSPECT_ACCOUNT,
  INSPECT_COMMAND_ACCOUNT,
  INSPECT_JOURNAL_ID,
  INSPECT_SQL_PATH,
  SITE_ACCOUNT_PREFIX,
  SITE_SQL_PATH,
  WINDOW_JOURNAL_ID,
} from "@plugins/apps/plugins/deploy/plugins/box-access/core";
import { RUN_USER_PREFIX } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import {
  AUDIT_COMMAND_TEXT_MAX,
  AUDIT_ENTRY_LIMIT,
  AUDIT_NO_SESSION,
  AUDIT_START_UNREAD,
  type AuditCommand,
  type AuditOutcome,
  type AuditSqlState,
  type AuditTier,
} from "./audit";

/**
 * The two journals a read replays: tier 1's (`inspect-shell` / `inspect-sql`,
 * fields `INSPECT_*`) and the windows' (`window-gate`, `window-shell`,
 * `site-sql`, fields `WINDOW_*`). Each names a field the same way after its
 * prefix, so one replay reads both.
 */
const SOURCES = {
  inspect: {
    journalId: INSPECT_JOURNAL_ID,
    prefix: "INSPECT_",
    sqlPath: INSPECT_SQL_PATH,
  },
  window: {
    journalId: WINDOW_JOURNAL_ID,
    prefix: "WINDOW_",
    sqlPath: SITE_SQL_PATH,
  },
} as const;
type Source = keyof typeof SOURCES;

/** A field a window entry has and tier 1's has not. */
const WINDOW_ONLY_FIELDS = [
  "WINDOW_EVENT",
  "WINDOW_GRANT",
  "WINDOW_TIER",
  "WINDOW_SITE",
  "WINDOW_REASON",
] as const;

/** The fields both journals spell the same after their prefix. */
const SHARED_FIELDS = [
  "RUN",
  "SCOPE",
  "CONVERSATION",
  "COMMAND_SHA256",
  "COMMAND_B64",
  "EXIT",
  "DURATION_MS",
  "STDOUT_BYTES",
  "COMPOSITION",
  "SQL_SHA256",
  "SQL_B64",
] as const;

/** The journal fields a read asks for (`--output-fields`); journalctl adds its own `__` fields. */
const AUDIT_FIELDS = [
  "SYSLOG_IDENTIFIER",
  ...SHARED_FIELDS.map((f) => `WINDOW_${f}`),
  ...WINDOW_ONLY_FIELDS,
  "INSPECT_PHASE",
  ...SHARED_FIELDS.map((f) => `INSPECT_${f}`),
  "_SYSTEMD_SESSION",
  // Set by journald from the sender's credentials: the one field no writer
  // chooses. Any account can write `SYSLOG_IDENTIFIER=equin-inspect`.
  "_UID",
] as const;

/**
 * The first line of a read: the inspect account's uid, then the command
 * account's (absent on a box converged before it), so entries another account
 * wrote can be told apart.
 */
const UID_LINE = "@@equin-inspect-uid ";

/** The second line: the uids of the box's run users, the only writers of a query entry (`inspect-sql` and `site-sql` run as one). */
const RUN_UIDS_LINE = "@@equin-inspect-run-uids ";

/** The third line: each site's tier-2 account as `<site>:<uid>`, the writer of its windows' end entries. */
const SITE_UIDS_LINE = "@@equin-site-uids ";

/**
 * The command the box runs to read its audit back: the inspect accounts' uids,
 * the run users' uids, the site accounts' uids,
 * then the newest {@link AUDIT_ENTRY_LIMIT} entries of `equin-inspect` and
 * `equin-window` together, newest first, one JSON object per line.
 * Without `--all`, journalctl writes a field over 4096 bytes as `null`, which
 * keeps a read bounded (1000 entries of at most a few KB each).
 */
export const AUDIT_JOURNAL_COMMAND = `printf '${UID_LINE}%s\\n' "$(id -u ${INSPECT_ACCOUNT}) $(id -u ${INSPECT_COMMAND_ACCOUNT} 2>/dev/null)"; printf '${RUN_UIDS_LINE}%s\\n' "$(getent passwd | awk -F: 'index($1, "${RUN_USER_PREFIX}") == 1 { printf "%s ", $3 }')"; printf '${SITE_UIDS_LINE}%s\\n' "$(getent passwd | awk -F: 'index($1, "${SITE_ACCOUNT_PREFIX}") == 1 { printf "%s:%s ", substr($1, ${SITE_ACCOUNT_PREFIX.length + 1}), $3 }')"; journalctl -t ${INSPECT_JOURNAL_ID} -t ${WINDOW_JOURNAL_ID} -o json --no-pager -r -n ${AUDIT_ENTRY_LIMIT} --output-fields=${AUDIT_FIELDS.join(",")}`;

/**
 * A journal field as journalctl's JSON writes it: a string; an array of byte
 * values when it is not valid UTF-8; `null` when it is over 4096 bytes (no
 * `--all`); an array of these when the entry holds the field more than once.
 */
const Scalar = z.union([z.string(), z.array(z.number().int()), z.null()]);
const FieldValue = z.union([Scalar, z.array(Scalar)]);

const EntrySchema = z
  .object({
    __CURSOR: z.string(),
    __REALTIME_TIMESTAMP: z.string().regex(/^\d+$/),
    _BOOT_ID: z.string().optional(),
  })
  .catchall(FieldValue);

type Entry = z.infer<typeof EntrySchema>;
type ScalarValue = z.infer<typeof Scalar>;

const TOO_LONG = Symbol("too-long");

function scalarText(v: ScalarValue): string | typeof TOO_LONG {
  if (v === null) return TOO_LONG;
  if (typeof v === "string") return v;
  return new TextDecoder().decode(Uint8Array.from(v));
}

/** A field's text; {@link TOO_LONG} when journalctl left it out for its size; null when absent. */
function field(entry: Entry, name: string): string | typeof TOO_LONG | null {
  const v = entry[name];
  if (v === undefined) return null;
  if (v === null || typeof v === "string") return scalarText(v);
  if (v.length === 0) return null;
  // An array of numbers is one non-UTF-8 value; an array of anything else is
  // a field written more than once (only the account's own `logger` could):
  // the first.
  if (typeof v[0] === "number") return scalarText(v as number[]);
  return scalarText(v[0] as ScalarValue);
}

function text(entry: Entry, name: string): string | null {
  const v = field(entry, name);
  return v === TOO_LONG ? null : v;
}

function int(entry: Entry, name: string): number | null {
  const v = text(entry, name);
  return v !== null && /^-?\d+$/.test(v) ? Number(v) : null;
}

function decodeB64(
  b64: string | typeof TOO_LONG | null,
  what: "command" | "query",
  source: Source,
  match: string | null,
): string {
  if (b64 === TOO_LONG) {
    return `(over 3 KB, not shown here: ./equin box run 'journalctl -t ${SOURCES[source].journalId} -a${match === null ? "" : ` ${match}`}' reads it)`;
  }
  if (b64 === null) return `(no ${what} recorded)`;
  let binary: string;
  try {
    binary = atob(b64);
  } catch (err) {
    if (err instanceof DOMException) return `(not valid base64: ${b64})`;
    throw err;
  }
  return new TextDecoder().decode(
    Uint8Array.from(binary, (c) => c.charCodeAt(0)),
  );
}

/** Cut on code points, so a surrogate pair is never split. */
function cut(full: string): { text: string; cut: boolean } {
  const points = Array.from(full);
  return points.length > AUDIT_COMMAND_TEXT_MAX
    ? { text: points.slice(0, AUDIT_COMMAND_TEXT_MAX).join(""), cut: true }
    : { text: full, cut: false };
}

export class AuditParseError extends Error {}

/** A uid line of a read's header: its prefix, then what follows. */
function headerLine(
  line: string | undefined,
  prefix: string,
  what: string,
): string {
  if (line === undefined || !line.startsWith(prefix)) {
    throw new AuditParseError(
      `the box's answer does not start with ${what}: ${(line ?? "").slice(0, 200)}`,
    );
  }
  return line.slice(prefix.length);
}

/** Where a command's SQL stands while the read replays its entries. */
interface Open {
  command: AuditCommand;
  session: string | null;
  hash: string;
  /** What its end must name the same (tier, site, grant, conversation, command hash): an end naming another is not its. */
  ident: string;
  /** The window's site (`WINDOW_SITE`): a tier-2 end is its account's, and a tier-2 query its composition's. */
  site: string | null;
  queries: string[];
}

/** The phase a window entry's `WINDOW_EVENT` is, in tier 1's words; null for a window's open / close (shown on its grant). */
function windowPhase(event: string | null): string | null {
  if (event === null) return null;
  switch (event) {
    case "command":
      return "start";
    case "end":
    case "sql":
    case "refused":
      return event;
    default:
      return null;
  }
}

/**
 * The commands in one read of the box's audit ({@link AUDIT_JOURNAL_COMMAND}'s
 * output: the three uid lines, then journal entries newest first), newest
 * first — tier 1's (`equin-inspect`) and the windows' (`equin-window`, tiers
 * 2 and 3) in one list, each row saying its tier and, for a window, its grant.
 *
 * Each start entry is a command (a window's is `window-gate`'s `command`
 * entry). Every entry of a session carries its run id (`INSPECT_RUN` /
 * `WINDOW_RUN`): an end and each query (`sql`) entry join the start of their
 * run. A query of run `none` (a process the command detached, which lost its
 * ancestry) joins the start of its login scope (`…_SCOPE`,
 * `…/session-<n>.scope`, which it cannot leave). A query nothing claims is a
 * row of its own: {@link AUDIT_START_UNREAD} when its run or scope names a
 * session older than the window, else {@link AUDIT_NO_SESSION}. Entries from
 * a box whose scripts predate the run id carry none and pair as they used
 * to: by login session, then — journald sometimes drops a short-lived
 * `logger`'s session — the NEWEST open run-less start of the same
 * conversation, grant and command hash whose session does not differ. An end
 * whose start is older than the window is dropped. A window's refusal is a
 * row of its own (`refused`, the gate's reason as its command). A line that
 * is JSON but no entry of either journal is skipped and counted, so one odd
 * entry never blanks the list. Throws {@link AuditParseError} when the
 * answer is not this read's at all.
 *
 * Who wrote each entry is journald's `_UID`: tier 1's start the inspect
 * account, its end the command account (or, before the sandbox, the inspect
 * account); a window's command and refusal root (`window-gate`), its
 * end root (tier 3) or the site's tier-2 account; a query a site's run user.
 * Anything else is flagged (`writer: "other"`), never dropped.
 */
export function parseAuditJournal(stdout: string): {
  commands: AuditCommand[];
  entryCount: number;
  skippedEntries: number;
  oldestAtMs: number | null;
} {
  const lines = stdout.split("\n");
  const [inspectUid = "", commandUid = null, ...extra] = headerLine(
    lines.shift(),
    UID_LINE,
    `${INSPECT_ACCOUNT}'s uid`,
  )
    .split(" ")
    .filter((u) => u !== "");
  if (
    !/^\d+$/.test(inspectUid) ||
    (commandUid !== null && !/^\d+$/.test(commandUid)) ||
    extra.length > 0
  ) {
    throw new AuditParseError(
      `the box answered an odd ${INSPECT_ACCOUNT} uid: ${inspectUid.slice(0, 200)}`,
    );
  }
  const runUids = new Set(
    headerLine(lines.shift(), RUN_UIDS_LINE, "the run users' uids")
      .split(" ")
      .filter((u) => u !== ""),
  );
  /** Each site's tier-2 account uid, by site. */
  const siteUids = new Map(
    headerLine(lines.shift(), SITE_UIDS_LINE, "the site accounts' uids")
      .split(" ")
      .filter((u) => u.includes(":"))
      .map((u) => {
        const i = u.lastIndexOf(":");
        return [u.slice(0, i), u.slice(i + 1)] as const;
      }),
  );

  const newestFirst: { e: Entry; source: Source }[] = [];
  let skippedEntries = 0;
  for (const line of lines) {
    if (line.trim() === "") continue;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw new AuditParseError(
          `the box's journal answered a line that is not JSON: ${line.slice(0, 200)}`,
        );
      }
      throw err;
    }
    const parsed = EntrySchema.safeParse(json);
    if (!parsed.success) {
      skippedEntries++;
      continue;
    }
    const id = text(parsed.data, "SYSLOG_IDENTIFIER");
    const source = (Object.keys(SOURCES) as Source[]).find(
      (k) => SOURCES[k].journalId === id,
    );
    if (source === undefined) skippedEntries++;
    else newestFirst.push({ e: parsed.data, source });
  }
  // journalctl -r answers in journal order, reversed: replay it oldest first
  // so an end pairs with a start before it (never re-sorted by wall clock,
  // which can step back between the two).
  const entries = newestFirst.slice().reverse();
  const atMs = (e: Entry): number =>
    Math.floor(Number(e.__REALTIME_TIMESTAMP) / 1000);

  const commands: AuditCommand[] = [];
  const all: Open[] = [];
  /** Starts by source and run id: a run's entries all join its start. */
  const byRun = new Map<string, Open>();
  /** Starts by source and login scope (boot and cgroup): a detached query's way back to its session. */
  const byScope = new Map<string, Open>();
  /** Run-less starts (an older box's) whose end has not come yet. */
  const legacyOpen: Open[] = [];
  /** `none` is the scripts' word for no session: it joins nothing. */
  const joinable = (run: string | null): run is string =>
    run !== null && run !== "none";

  for (const { e, source } of entries) {
    const { prefix, sqlPath } = SOURCES[source];
    const f = (name: (typeof SHARED_FIELDS)[number]): string | null =>
      text(e, prefix + name);
    const raw = (name: (typeof SHARED_FIELDS)[number]) =>
      field(e, prefix + name);
    const r = f("RUN");
    const run = r === null || r === "" ? null : r;
    const runKey = (rn: string): string => `${source}:${rn}`;
    const sc = f("SCOPE");
    const scope =
      sc === null || !/\/session-[^/]+\.scope$/.test(sc)
        ? null
        : `${source}:${e._BOOT_ID ?? ""}:${sc}`;
    const sess = text(e, "_SYSTEMD_SESSION");
    const session =
      sess === null ? null : `${source}:${e._BOOT_ID ?? ""}:${sess}`;
    const grant = source === "window" ? text(e, "WINDOW_GRANT") : null;
    const hash = `${source}:${grant ?? ""}:${f("CONVERSATION") ?? ""}:${f("COMMAND_SHA256") ?? ""}`;
    const site = source === "window" ? text(e, "WINDOW_SITE") : null;
    const tierText = source === "window" ? text(e, "WINDOW_TIER") : null;
    // A window entry naming no tier 2 or 3 is no window-gate's: read as 3,
    // the widest, never hidden as tier 1.
    const tier: AuditTier =
      source === "inspect" ? "1" : tierText === "2" ? "2" : "3";
    const ident = `${hash}:${tier}:${site ?? ""}`;
    const uid = text(e, "_UID");
    const phase =
      source === "inspect"
        ? text(e, "INSPECT_PHASE")
        : windowPhase(text(e, "WINDOW_EVENT"));
    /**
     * Whether the account the scripts write this entry as wrote it. An end
     * is judged by its START's tier and site (`of`), never by what the end
     * itself claims: a site's account may write an end only for its own
     * site's tier-2 commands.
     */
    const byExpectedWriter = (of?: Open): boolean => {
      if (uid === null) return false;
      if (phase === "sql") return runUids.has(uid);
      // A start is the login account's (inspect-shell); an end the command
      // account's (inspect-run, in the sandbox), or the login account's on a
      // box converged before the sandbox.
      if (source === "inspect")
        return phase === "end"
          ? uid === inspectUid || uid === commandUid
          : uid === inspectUid;
      if (phase === "end" && of?.command.tier === "2") {
        return of.site !== null && siteUids.get(of.site) === uid;
      }
      return uid === "0";
    };
    const base = {
      id: e.__CURSOR,
      startedAtMs: atMs(e),
      run,
      tier,
      grant: grant === null || grant === "-" ? null : grant,
      sqlState: "none" as AuditSqlState,
      sql: null,
      sqlCut: false,
      writer: byExpectedWriter() ? source : ("other" as const),
      writerUid: uid,
      exitCode: null,
      durationMs: null,
      stdoutBytes: null,
    };

    if (phase === "start") {
      const command = cut(
        decodeB64(
          raw("COMMAND_B64"),
          "command",
          source,
          run === null ? null : `${prefix}RUN=${run}`,
        ),
      );
      const entry: AuditCommand = {
        ...base,
        conversation: f("CONVERSATION") ?? "unattributed",
        command: command.text,
        commandCut: command.cut,
        sha256: f("COMMAND_SHA256") ?? "",
        // A run-less start is an older box's, whose sql script recorded no query.
        sqlState:
          run === null && command.text.includes(sqlPath)
            ? "not-recorded"
            : "none",
        outcome: "no-end",
      };
      commands.push(entry);
      const open: Open = {
        command: entry,
        session,
        hash,
        ident,
        site,
        queries: [],
      };
      all.push(open);
      // A start another account wrote is a flagged row that claims nothing:
      // it cannot take a real command's run, scope or end. A second start
      // claiming a run already read is no shell's either (each run is one
      // process): it stays a row, its run joins nothing.
      if (entry.writer === "other") continue;
      if (run === null) legacyOpen.push(open);
      else if (joinable(run) && !byRun.has(runKey(run)))
        byRun.set(runKey(run), open);
      if (scope !== null && !byScope.has(scope)) byScope.set(scope, open);
    } else if (phase === "end") {
      const start =
        run === null ? takeLegacy(session, hash) : byRun.get(runKey(run));
      // A query-only row (a start older than the window) has no command to end.
      if (start === undefined || start.command.outcome === "query-only")
        continue;
      const c = start.command;
      // A second end of one run, or one naming another command than its
      // start (a forged end aimed at it): flagged on the command, never
      // taken as its outcome.
      if (c.outcome !== "no-end" || start.ident !== ident) {
        c.writer = "other";
        continue;
      }
      const exitCode = int(e, `${prefix}EXIT`);
      c.exitCode = exitCode;
      c.durationMs = int(e, `${prefix}DURATION_MS`);
      c.stdoutBytes = int(e, `${prefix}STDOUT_BYTES`);
      c.outcome = outcomeOf(exitCode);
      // An end another account wrote marks its command too.
      if (!byExpectedWriter(start)) c.writer = "other";
    } else if (phase === "refused") {
      const reason = cut(text(e, "WINDOW_REASON") ?? "(no reason recorded)");
      commands.push({
        ...base,
        conversation: f("CONVERSATION") ?? "-",
        command: reason.text,
        commandCut: reason.cut,
        sha256: "",
        outcome: "refused",
      });
    } else if (phase === "sql") {
      const sqlSha = f("SQL_SHA256");
      const query = decodeB64(
        raw("SQL_B64"),
        "query",
        source,
        sqlSha === null ? null : `${prefix}SQL_SHA256=${sqlSha}`,
      );
      // The sql scripts run as a site's run user: an entry any other account
      // wrote (the inspect account's own logger included) is flagged.
      const byRunUser = uid !== null && runUids.has(uid);
      let owner = joinable(run)
        ? byRun.get(runKey(run))
        : scope === null
          ? undefined
          : byScope.get(scope);
      if (owner === undefined) {
        const row: AuditCommand = {
          ...base,
          conversation:
            joinable(run) || scope !== null
              ? AUDIT_START_UNREAD
              : AUDIT_NO_SESSION,
          command: `${sqlPath} ${f("COMPOSITION") ?? "?"}`,
          commandCut: false,
          sha256: "",
          sqlState: "recorded",
          outcome: "query-only",
        };
        commands.push(row);
        owner = {
          command: row,
          session: null,
          hash: "",
          ident: "",
          site: null,
          queries: [],
        };
        all.push(owner);
        // Its run's (or scope's) later queries join this row.
        if (joinable(run)) byRun.set(runKey(run), owner);
        else if (scope !== null) byScope.set(scope, owner);
      }
      owner.command.sqlState = "recorded";
      // A forged query is flagged on itself, never on the real command it
      // joined (anyone reading the journal sees run ids). A tier-2 window's
      // queries are its own site's: another site's run user wrote any other.
      const script = sqlPath.slice(sqlPath.lastIndexOf("/") + 1);
      const composition = f("COMPOSITION");
      owner.queries.push(
        !byRunUser
          ? `-- written by uid ${uid ?? "unknown"}, not a site's run user: not what ${script} recorded\n${query}`
          : owner.command.tier === "2" && composition !== owner.site
            ? `-- a query on ${composition ?? "?"}, not this window's site ${owner.site ?? "?"}: not what this window's ${script} recorded\n${query}`
            : query,
      );
    }
  }
  for (const o of all) {
    if (o.queries.length === 0) {
      const sqlPath = o.command.tier === "1" ? INSPECT_SQL_PATH : SITE_SQL_PATH;
      if (o.command.run !== null && o.command.command.includes(sqlPath)) {
        o.command.sqlState = "missing";
      }
      continue;
    }
    const sql = cut(o.queries.join("\n\n"));
    o.command.sql = sql.text;
    o.command.sqlCut = sql.cut;
  }
  commands.reverse();
  const oldest = entries[0];
  return {
    commands,
    entryCount: entries.length + skippedEntries,
    skippedEntries,
    oldestAtMs: oldest === undefined ? null : atMs(oldest.e),
  };

  /** The run-less start an older box's run-less end closes (see above), taken off the open list. */
  function takeLegacy(session: string | null, hash: string): Open | undefined {
    let i =
      session === null
        ? -1
        : legacyOpen.findIndex((o) => o.session === session);
    if (i === -1) {
      for (let j = legacyOpen.length - 1; j >= 0; j--) {
        const o = legacyOpen[j]!;
        if (
          o.hash === hash &&
          (o.session === null || session === null || o.session === session)
        ) {
          i = j;
          break;
        }
      }
    }
    if (i === -1) return undefined;
    return legacyOpen.splice(i, 1)[0];
  }
}

function outcomeOf(exitCode: number | null): AuditOutcome {
  if (exitCode === null) return "failed";
  if (exitCode === 0) return "ok";
  if (exitCode === 124 || exitCode === 137) return "killed";
  return "failed";
}
