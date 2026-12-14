import { defineCliCommand } from "@plugins/framework/plugins/cli/core";

/**
 * `db` is a GROUP: it routes and never runs. The declaration union makes that
 * exclusive — a group has `subcommands` and cannot also carry `run` — so
 * `./equin db` printing its own help rather than doing something is a
 * property of the shape, not of a runtime check.
 *
 * `fork --replace` is the supported way back for a worktree database the
 * migrations on disk can no longer apply to (the runner names it when it
 * refuses to boot). `upgrade` moves the machine's embedded cluster to the
 * PostgreSQL major main declares (`database/embedded/major-upgrade`).
 */
export default defineCliCommand({
  name: "db",
  description:
    "Database operations: worktree forks, the cluster's major upgrade, a database's locale move",
  subcommands: [
    defineCliCommand<[string | undefined], { replace?: boolean }>({
      name: "fork",
      description:
        "Fork the main (base) DB into [target]. For worktrees created " +
        "outside equin (git worktree add), which get no fork on creation. " +
        "Idempotent: a no-op if the DB already exists, unless --replace. " +
        "Needs no running backend: which tables must not be copied is read " +
        "from this checkout's plugin declarations.",
      arguments: [
        {
          name: "[target]",
          description: "database to create (defaults to the current worktree)",
        },
      ],
      options: [
        {
          flags: "--replace",
          description:
            "Drop [target] first and fork it afresh from main — for a worktree DB " +
            "whose migration state no longer matches the files on disk. Loses " +
            "every row only that DB has. Refused for main's DB.",
        },
      ],
      run: () => import("./fork"),
    }),
    defineCliCommand<
      [string | undefined],
      { revert?: boolean; dropBackup?: boolean; main?: boolean; jobs?: string }
    >({
      name: "relocale",
      description:
        "Move [target]'s database onto the declared locale (builtin C.UTF-8, " +
        "database/core's DATABASE_LOCALE): its backend is held down, the data " +
        "dumped, restored into a database created with that locale, compared " +
        "table by table, and swapped in. The original is kept for --revert.",
      arguments: [
        {
          name: "[target]",
          description:
            "namespace whose database moves (defaults to the current worktree)",
        },
      ],
      options: [
        {
          flags: "--revert",
          description:
            "Put the kept original back. Every write made since the move is LOST.",
        },
        {
          flags: "--drop-backup",
          description:
            "Drop the kept original: only when it carries the move's verified stamp " +
            "and the database under [target] is the very copy that stamp names (same oid). " +
            "Migrations since the move do not matter.",
        },
        {
          flags: "--main",
          description:
            "Required when [target] is main's database: equin is offline for the move (D40).",
        },
        {
          flags: "--jobs <n>",
          description: "Parallel dump / restore workers (default 8).",
        },
      ],
      run: () => import("./relocale"),
    }),
    defineCliCommand<
      [],
      {
        check?: boolean;
        retry?: boolean;
        revert?: boolean;
        unattended?: boolean;
        result?: string;
      }
    >({
      name: "upgrade",
      description:
        "Move this machine's embedded Postgres cluster to the major main " +
        "declares (pg_upgrade). Without a flag it runs NOW: equin is offline " +
        "for the window it prints first (a few seconds per database). Does " +
        "nothing when the cluster is already on that major.",
      options: [
        {
          flags: "--check",
          description:
            "Print the plan and the expected downtime, and run pg_upgrade --check " +
            "against the live cluster. No downtime; nothing is kept.",
        },
        {
          flags: "--retry",
          description:
            "Clear a failed (or reverted) upgrade's mark, which stops automatic " +
            "runs, and run the upgrade now.",
        },
        {
          flags: "--revert",
          description:
            "Go back to the cluster the last upgrade started from (kept 30 days). " +
            "Every write made since the upgrade is LOST.",
        },
        {
          flags: "--unattended",
          description:
            "What main's convergence run runs after its gateway follow: finish an " +
            "earlier window's work, run a due upgrade, and report a blocked one " +
            "once per reason. Writes its verdict to --result.",
        },
        {
          flags: "--result <path>",
          description: "With --unattended: where to write the verdict (JSON).",
        },
      ],
      run: () => import("./upgrade"),
    }),
    defineCliCommand<[], { apply?: boolean }>({
      name: "split-clusters",
      description:
        "Split this host's databases between the durable cluster (main's and " +
        "each composition's) and the crash-unsafe scratch cluster (worktree " +
        "forks, the test pool), decision D46. Writes `clusters` to " +
        "database.json once the scratch cluster answers; moves nothing (a " +
        "worktree's database moves at its next build) and restarts nothing.",
      options: [
        {
          flags: "--apply",
          description: "Write it (without: a dry run printing the plan).",
        },
      ],
      run: () => import("./split-clusters"),
    }),
  ],
});
