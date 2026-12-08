import { defineSecretNamespace } from "@plugins/infra/plugins/secrets/core";

/**
 * Tier 1 of agent access to a deployed site's box: an unprivileged account
 * whose permissions ARE the guard. Design:
 * `research/2026-11-25-global-box-investigation-access.md` §1–§4.
 */

/** The box account the inspect key logs in as. Never root, never the run user. */
export const INSPECT_ACCOUNT = "equin-inspect";

/**
 * The account every tier-1 command runs as, inside its sandbox unit: never
 * the one that logs in. A process of the same uid outside the sandbox (the
 * login session's own, the account's user manager) would expose the host's
 * root through `/proc/<pid>/root`; this account never logs in, so it has
 * none. A system account with no home and no shell.
 */
export const INSPECT_COMMAND_ACCOUNT = "equin-inspect-cmd";

/** The read-only Postgres role `inspect-sql` connects as. */
export const INSPECT_DB_ROLE = "equin_inspect";

/** Where converge installs the box-side scripts (root-owned, 0755). */
export const BOX_ACCESS_LIB_DIR = "/usr/local/lib/equin";

/** The forced command of the inspect key: every session of it runs this. */
export const INSPECT_SHELL_PATH = `${BOX_ACCESS_LIB_DIR}/inspect-shell`;

/**
 * The one command the inspect account may run as a composition's run user
 * (sudoers): SQL on stdin, run through psql as {@link INSPECT_DB_ROLE}.
 */
export const INSPECT_SQL_PATH = `${BOX_ACCESS_LIB_DIR}/inspect-sql`;

/**
 * The one command the inspect account may run as root (sudoers):
 * `inspect-sandbox <run> <conversation> <b64 command>`, which starts the
 * command's sandbox unit ({@link INSPECT_RUN_UNIT_PREFIX}). `inspect-shell`
 * execs into it once the command's start entry is journaled.
 */
export const INSPECT_SANDBOX_PATH = `${BOX_ACCESS_LIB_DIR}/inspect-sandbox`;

/**
 * What the sandbox unit runs, as the inspect account: the command under its
 * bounds, then its end entry and the exit trailer.
 */
export const INSPECT_RUN_PATH = `${BOX_ACCESS_LIB_DIR}/inspect-run`;

/**
 * Each command's sandbox: the transient system unit
 * `equin-inspect-run-<run>.service` in the account's slice. Only root names
 * one (the account may not start a system unit), so its cgroup is how
 * `inspect-sql` knows the run it belongs to.
 */
export const INSPECT_RUN_UNIT_PREFIX = "equin-inspect-run-";

/** journald `SYSLOG_IDENTIFIER` of every audit entry `inspect-shell` writes. */
export const INSPECT_JOURNAL_ID = "equin-inspect";

/**
 * The last stderr line `inspect-shell` writes: this prefix, then the command's
 * exit code. The session itself always exits 0 once the command ran, so an
 * SSH failure is only ever the transport, and a command's own non-zero exit
 * (`grep` finding nothing) keeps its stdout.
 */
export const INSPECT_EXIT_TRAILER = "@@equin-inspect-exit ";

/** Bounds `inspect-shell` holds every command to. */
export const INSPECT_LIMITS = Object.freeze({
  /** Wall clock per command; `timeout` kills it (exit 124) past this. */
  timeoutSec: 120,
  /** stdout past this is cut (the CLI says so). */
  maxStdoutBytes: 16 * 1024 * 1024,
  /** stderr past this is cut. */
  maxStderrBytes: 1024 * 1024,
  /** `ulimit -f`: the largest file a command may write (scratch in its private /tmp). */
  maxFileBytes: 64 * 1024 * 1024,
  /** The account's slice: CPU share of one core, memory, processes. */
  cpuQuotaPct: 50,
  memoryMaxMb: 512,
  tasksMax: 64,
  /**
   * The sandbox unit's own `RuntimeMaxSec`: past the command's timeout and
   * its end entry, systemd stops the unit, whatever is left in it.
   */
  runtimeMaxSec: 180,
  /** psql wall clock inside `inspect-sql`, under the session's own timeout. */
  sqlTimeoutSec: 100,
  /** Role-level `statement_timeout`. */
  statementTimeoutSec: 30,
  /** Role-level `CONNECTION LIMIT`. */
  connectionLimit: 2,
  /**
   * The largest SQL `inspect-sql` takes. It journals every query in full
   * before running it, so a bigger one is refused rather than recorded in
   * part (a query is rarely over a few KB; this keeps one entry small).
   */
  maxSqlBytes: 64 * 1024,
});

/**
 * The journal entry phases `inspect-shell` and `inspect-sql` write
 * (`INSPECT_PHASE`): a command's start and end, and each query `inspect-sql`
 * ran inside it. Every entry of one session carries the same `INSPECT_RUN`.
 */
export const INSPECT_PHASES = ["start", "end", "sql"] as const;

/**
 * Each server's inspect key (ed25519, private half), keyed by server id.
 *
 * `machine` scope, unlike the deploy key's `deploy-ssh` (instance): the inspect
 * key is the agents' credential, meant to be used from every checkout, and a
 * server id is the same row in main and every worktree fork. Instance scope
 * would leave a key minted by a worktree's converge in that worktree's overlay,
 * invisible to every other agent, and the next converge from main would mint a
 * second one and replace the box's authorized key. Its power is bounded on the
 * box, so sharing it costs nothing.
 */
export const INSPECT_KEY_NAMESPACE = defineSecretNamespace("deploy-inspect", {
  scope: "machine",
  worktrees: {
    kind: "readable",
    why: "each server's inspect key — the agents' read-only, audited account on the box (`./equin box`)",
  },
});

// ── Tiers 2 and 3: windows the user opens with a passkey ────────────────────
// Design: research/2026-11-25-global-box-investigation-access.md §3. The box
// verifies each window itself (`window-gate`), from the statement the user
// signed through auth/privileged-access (grant kind `box.window`).

/**
 * The box account tier 2's key logs in as for one site: `equin-site-<site>`,
 * that site's run user's power through sudo, nothing more. One account per
 * site, so a window signed for one site cannot act as another site's run user
 * on the same box: its sudo lines name only its own site, and `window-gate`
 * checks the statement's `scope.site` against the site its sudo line fixes.
 */
export function siteAccount(site: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(site))
    throw new Error(
      `siteAccount: ${JSON.stringify(site)} is not a composition name`,
    );
  const name = `${SITE_ACCOUNT_PREFIX}${site}`;
  // useradd's limit; the run user (svc-<site>) has the same one, 7 chars later.
  if (name.length > SITE_ACCOUNT_MAX)
    throw new Error(
      `siteAccount: ${name} is over ${SITE_ACCOUNT_MAX} characters, a Linux user name's limit: tier 2 needs a composition name of at most ${SITE_ACCOUNT_MAX - SITE_ACCOUNT_PREFIX.length} characters`,
    );
  return name;
}
export const SITE_ACCOUNT_PREFIX = "equin-site-";
const SITE_ACCOUNT_MAX = 32;

/** The forced command of the tier-2 and tier-3 keys: `window-shell <tier>`. */
export const WINDOW_SHELL_PATH = `${BOX_ACCESS_LIB_DIR}/window-shell`;

/**
 * The verifier (python3 + openssl, run as root): checks a window's signed
 * statement against the box's approvers, records it, closes it.
 */
export const WINDOW_GATE_PATH = `${BOX_ACCESS_LIB_DIR}/window-gate`;

/** Tier 2's SQL: SQL on stdin, run by psql as the site's own (superuser) role. */
export const SITE_SQL_PATH = `${BOX_ACCESS_LIB_DIR}/site-sql`;

/** The approver passkeys the box trusts (`<role> <rpId> <credentialId> <spki> <label>` per line), written by converge. */
export const BOX_APPROVERS_PATH = "/etc/equin/approvers";

/** This box's identity (its `deploy_servers.id`), which a window's `scope.server` must name. */
export const BOX_ID_PATH = "/etc/equin/box-id";

/** One root-owned record per window the box has seen (open or closed): the nonce store. */
export const WINDOW_STATE_DIR = "/var/lib/equin/windows";

/**
 * In {@link WINDOW_STATE_DIR}: the lock every gate run and converge's approvers
 * step take, and the issuedAt (epoch seconds) of the last approvers.change the
 * box took — applied by the gate, or already reflected when converge wrote
 * the file.
 */
export const WINDOW_STATE_LOCK = ".lock";
export const APPROVERS_APPLIED_FILE = "approvers-applied";

/** journald `SYSLOG_IDENTIFIER` of every tier-2 / tier-3 entry. */
export const WINDOW_JOURNAL_ID = "equin-window";

/** The last stderr line `window-shell` writes, then the command's exit code (as {@link INSPECT_EXIT_TRAILER}). */
export const WINDOW_EXIT_TRAILER = "@@equin-window-exit ";

/** The first word of a refusal for want of an open window: the CLI names the MCP tool that asks for one. */
export const NO_WINDOW = "no-window";

/** Bounds `window-shell` holds a command to (a restart or a migration takes longer than a read). */
export const WINDOW_LIMITS = Object.freeze({
  timeoutSec: 600,
  maxStdoutBytes: 16 * 1024 * 1024,
  maxStderrBytes: 1024 * 1024,
  /** psql wall clock inside `site-sql`, under the command's own timeout. */
  sqlTimeoutSec: 540,
  /** The largest SQL `site-sql` takes (it journals every query in full first). */
  maxSqlBytes: 64 * 1024,
  /** How far a statement's issuedAt may run ahead of the box's clock. */
  clockSkewSec: 300,
  /** The longest window the box accepts (the primitive's cap). */
  maxWindowSec: 12 * 60 * 60,
});

/**
 * Each server's tier-2 key (logs in as each site's {@link siteAccount}) and tier-3 key
 * (logs in as root), keyed by server id. Readable from every checkout like the
 * inspect key: without an open window the box runs nothing for either (the
 * forced command asks `window-gate`), so holding them costs nothing.
 */
export const SITE_KEY_NAMESPACE = defineSecretNamespace("deploy-site", {
  scope: "machine",
  worktrees: {
    kind: "readable",
    why: "each server's tier-2 key — runs only inside a window the user opened with a passkey (`./equin box run --tier 2`)",
  },
});
export const ROOT_OP_KEY_NAMESPACE = defineSecretNamespace("deploy-root-op", {
  scope: "machine",
  worktrees: {
    kind: "readable",
    why: "each server's tier-3 key — runs only inside a window the user opened with a passkey (`./equin box run --tier 3`), and closes windows",
  },
});
