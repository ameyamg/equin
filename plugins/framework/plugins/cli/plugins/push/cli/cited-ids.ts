import { z } from "zod";
import { namespaceClusterSync } from "@plugins/database/core";
import { openShortLivedClient } from "@plugins/database/plugins/admin/server";
import { queryRows } from "@plugins/database/plugins/sql-rows/core";
import { detectIds, type AnyIdKind } from "@plugins/ids/core";
import { MAIN_WORKTREE_NAME } from "@plugins/infra/plugins/namespace/core";
import {
  TASK_TRAILER,
  trailerArg,
} from "@plugins/infra/plugins/git/plugins/commit-trailers/core";
import {
  decisionExchangeIdKind,
  decisionIdKind,
} from "@plugins/tasks/plugins/decisions/core";
import {
  attemptIdKind,
  taskIdKind,
} from "@plugins/tasks/plugins/task-ids/core";

/**
 * The ids a push message is checked for, each with the table that holds it —
 * a closed list (plain data, not a registry): the records an agent names when
 * it says why a change was made, written only on main and kept there (a task
 * or decision is dropped, not deleted). Reports and conversations are left
 * out on purpose: retention sweeps reports and a conversation can be deleted,
 * so "main has no such row" would refuse an id that was real.
 *
 * Why: agents typed their own task id from memory and landed near misses that
 * name no task (a task's timestamp with its attempt's suffix). The pusher's
 * task is now stamped by push (`Equin-Task`), so it is never typed; an id
 * still typed is checked here before anything is written.
 */
export const CITED_ID_TABLES: readonly {
  kind: AnyIdKind;
  table: string;
}[] = [
  { kind: taskIdKind, table: "tasks" },
  { kind: attemptIdKind, table: "attempts" },
  { kind: decisionIdKind, table: "decisions" },
  { kind: decisionExchangeIdKind, table: "decision_exchanges" },
];

/**
 * `message` without its code spans: an id written as code (`` `task-…` ``) is
 * QUOTED — an incident naming a bad id, another instance's id — not cited.
 */
function withoutCodeSpans(message: string): string {
  return message.replace(/(`+)[^`]*?\1/g, " ");
}

/** Every distinct id of {@link CITED_ID_TABLES} written in `message`, in reading order. */
export function citedIdsOf(message: string): string[] {
  const kinds = CITED_ID_TABLES.map((t) => t.kind);
  return [
    ...new Set(detectIds(withoutCodeSpans(message), kinds).map((d) => d.id)),
  ];
}

/** The table an id of {@link CITED_ID_TABLES} lives in. */
function tableOf(id: string): string {
  const entry = CITED_ID_TABLES.find((t) => t.kind.is(id));
  if (!entry) throw new Error(`push: ${id} is not a cited id kind`);
  return entry.table;
}

/** This push's own records, as push itself stamps them. */
export interface OwnIds {
  taskId: string | null;
  attemptId: string | null;
  conversationId: string | null;
}

/**
 * The refusal for `unknown` ids cited in `-m`, naming this push's own ids
 * (which push stamps itself, so the message need not repeat them) — the
 * observed mistake was a near miss of exactly those.
 */
export function unknownCitedIdsMessage(
  unknown: readonly string[],
  own: OwnIds,
): string {
  const ownLines = [
    own.taskId && `  task          ${own.taskId}  (stamped as Equin-Task)`,
    own.attemptId &&
      `  attempt       ${own.attemptId}  (stamped as Equin-Attempt)`,
    own.conversationId &&
      `  conversation  ${own.conversationId}  (stamped as Equin-Conversation)`,
  ].filter((l): l is string => typeof l === "string");
  return [
    `Refused: the -m message cites ${unknown.length === 1 ? "an id" : "ids"} main's database does not hold: ${unknown.join(", ")}.`,
    `An id typed from memory is usually a near miss (a task's timestamp with an attempt's suffix). Copy it from where it is written (task_tree, the event that named it, query_db), or drop it.`,
    `To quote an id that names nothing here on purpose (an incident's bad id, another instance's), write it as code: \`task-…\`.`,
    ...(ownLines.length > 0
      ? [
          `This push's own ids are stamped on the commit by push — the message need not name them:`,
          ...ownLines,
        ]
      : []),
  ].join("\n");
}

/** What the cited-id step decided: the task trailer to stamp, or why the push is refused. */
export type CitedIdsResult =
  { ok: true; trailers: string[] } | { ok: false; message: string };

type Pool = Awaited<ReturnType<typeof openShortLivedClient>>;

/** The ids among `ids` main's database holds, one query per table. */
async function readKnownIds(
  pool: Pool,
  ids: readonly string[],
): Promise<Set<string>> {
  const byTable = new Map<string, string[]>();
  for (const id of ids) {
    const table = tableOf(id);
    byTable.set(table, [...(byTable.get(table) ?? []), id]);
  }
  const known = new Set<string>();
  for (const [table, tableIds] of byTable) {
    const rows = await queryRows(pool, {
      sql: `SELECT id FROM public.${table} WHERE id = ANY($1::text[])`,
      params: [tableIds],
      row: z.object({ id: z.string() }),
    });
    for (const r of rows) known.add(r.id);
  }
  return known;
}

/** The task an attempt belongs to (null: main has no such attempt). */
async function taskOfAttempt(
  pool: Pool,
  attemptId: string,
): Promise<string | null> {
  const rows = await queryRows(pool, {
    sql: "SELECT task_id FROM public.attempts WHERE id = $1",
    params: [attemptId],
    row: z.object({ task_id: z.string() }),
  });
  return rows[0]?.task_id ?? null;
}

/**
 * Decided once, before anything is written:
 *
 * - the `Equin-Task` trailer: the task this push's attempt belongs to, read
 *   from main's database — so the originating task is stamped, never typed;
 * - every id `message` cites (see {@link CITED_ID_TABLES}; code spans are
 *   quotes, not citations) must be held by main's database; any other
 *   refuses the push.
 *
 * Main's database is read on every attempt's push: a push while main's
 * cluster is down fails here, loudly, as a `--fixes-report` push always did.
 */
export async function resolveCitedIds(input: {
  message: string | undefined;
  attemptId: string | null;
  conversationId: string | undefined;
}): Promise<CitedIdsResult> {
  const cited = input.message ? citedIdsOf(input.message) : [];
  if (!input.attemptId && cited.length === 0) return { ok: true, trailers: [] };
  const pool = await openShortLivedClient(
    namespaceClusterSync(MAIN_WORKTREE_NAME),
    MAIN_WORKTREE_NAME,
  );
  try {
    return await judgeCitedIds(
      pool,
      input.attemptId,
      cited,
      input.conversationId,
    );
  } finally {
    await pool.end();
  }
}

async function judgeCitedIds(
  pool: Pool,
  attemptId: string | null,
  cited: readonly string[],
  conversationId: string | undefined,
): Promise<CitedIdsResult> {
  const taskId = attemptId ? await taskOfAttempt(pool, attemptId) : null;
  if (attemptId && taskId === null) {
    console.log(
      `Note: main's database has no attempt ${attemptId}, so this push is stamped with no Equin-Task.`,
    );
  }
  const trailers = taskId ? [trailerArg(TASK_TRAILER, taskId)] : [];
  if (cited.length === 0) return { ok: true, trailers };

  const onMain = await readKnownIds(pool, cited);
  const unknown = cited.filter((id) => !onMain.has(id));
  if (unknown.length === 0) return { ok: true, trailers };
  return {
    ok: false,
    message: unknownCitedIdsMessage(unknown, {
      taskId,
      attemptId,
      conversationId: conversationId ?? null,
    }),
  };
}
