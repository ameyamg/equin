import {
  exposedColumns,
  type ContributedColumns,
} from "@plugins/network/plugins/live/core";
import { mapRow, useLive } from "@plugins/network/plugins/live/web";
import {
  combineResources,
  mapResource,
  readyResource,
  ResourceErrorInline,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  mandateDefinitions,
  mandateIsKindOf,
} from "@plugins/tasks/plugins/orchestration/plugins/mandate/plugins/definitions/core";
import {
  conversationsById,
  taskMandates,
  taskMandateShape,
  taskWindow,
} from "@plugins/tasks/plugins/tasks-core/core";
import { supervisorMandate } from "@plugins/tasks/plugins/mandate-presets/core";
import { useTask } from "@plugins/tasks/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { useMemo } from "react";

// The mandate exposure's columns: a row reaching its task carries the task's
// effective mandate (`$columns`), and the done count filters by its `chain`.
const mandateColumns = exposedColumns(taskMandateShape.exposure);

/**
 * Whether `taskId` is a supervisor's root — its task STATES a mandate that is
 * a kind of supervisor (the plain one, a role session's, any mandate built on
 * it), read from the mandate definitions' lineage; a worker below it inherits
 * the mandate and is not one. Loading until the mandate is known; read live,
 * so a mandate changed mid-conversation moves it.
 *
 * The task's effective mandate is read from the row when the row carries its
 * slice (`$columns`: a list folding the mandate exposure puts it on every
 * row), else by the task's id — a row of a list that does not reach the task
 * included (`carried`).
 */
function useIsSupervisorRoot(
  taskId: string | null | undefined,
  columns: ContributedColumns | undefined,
): ResourceResult<boolean> {
  const id = taskId ?? null;
  const fromRow = mandateColumns.carried({ $columns: columns });
  const mandate = useLive(taskMandates, {
    id: fromRow === undefined ? id : null,
  });
  const definitions = useLive(mandateDefinitions);
  const rowStated =
    fromRow === undefined
      ? undefined
      : id !== null && fromRow.sourceTaskId === id
        ? fromRow.mandateId
        : null;
  return useMemo(
    () =>
      mapResource(
        combineResources({
          stated:
            rowStated === undefined
              ? mapRow(mandate, (r) =>
                  id !== null && r != null && r.sourceTaskId === id
                    ? r.mandateId
                    : null,
                )
              : readyResource(rowStated),
          definitions,
        }),
        ({ stated, definitions: defs }) =>
          stated !== null && mandateIsKindOf(defs, stated, supervisorMandate),
      ),
    [mandate, definitions, id, rowStated],
  );
}

/**
 * Whether a conversation is its supervisor's — the one running a task that is
 * a supervisor's root ({@link useIsSupervisorRoot}), not a conversation opened
 * beside it in the same worktree: a side chat states a mandate of its own
 * (`mandateRef`, a plain `interactive`) and is no supervisor, whatever its
 * task is.
 *
 * Each fact is read from the row when the row carries it — its own
 * `mandateRef` (the Queue's rows), its task's mandate (`$columns`, every list
 * row reaching its task) — so a list row needs no read of its own; else by id
 * (an id read with `null` reads nothing, so the hooks' order stays fixed).
 */
export function useIsSupervisorConversation(conv: {
  id: string;
  taskId?: string | null;
  mandateRef?: string | null;
  $columns?: ContributedColumns;
}): ResourceResult<boolean> {
  const carried = conv.mandateRef;
  const row = useLive(conversationsById, {
    id: carried === undefined ? conv.id : null,
  });
  const root = useIsSupervisorRoot(conv.taskId, conv.$columns);
  return useMemo(
    () =>
      mapResource(
        combineResources({
          ownMandate:
            carried === undefined
              ? mapRow(row, (r) => (r == null ? null : r.mandateRef))
              : readyResource(carried),
          root,
        }),
        ({ ownMandate, root: isRoot }) => ownMandate === null && isRoot,
      ),
    [row, root, carried],
  );
}

/** The ring's radius in its 14-unit box, and its circumference. */
const R = 5;
const CIRCUMFERENCE = 2 * Math.PI * R;

/** The column a task's mandate chain is filtered on (`tasks_ext_mandate.chain`). */
const CHAIN = "tasks_ext_mandate.chain";

/** A task that has settled: its tree's count moves up to the supervisor above it. */
const SETTLED_STATUSES = ["done", "dropped"] as const;

/**
 * How many open supervisors one tree may hold below its root. The read is
 * bounded at this; a tree past it is refused loudly rather than miscounted.
 */
const MAX_OPEN_SUBSUPERVISORS = 200;

/**
 * A supervisor's done count: how many tasks of its tree are done, with a ring
 * filled by the done share (empty for a supervisor that has filed nothing
 * yet). Hover for done / open / dropped.
 *
 * Its tree is every task filed under it, however deep (the exposed
 * `mandateChain` names every task stating a mandate above a task, so `hasAny:
 * [root]` reads the whole subtree) — EXCEPT the subtrees of the supervisors
 * below it that are still open: an open sub-supervisor counts its own tree on
 * its own chip, and once it is done or dropped its whole tree moves up to this
 * one. Read as the open sub-supervisors' ids, then ONE grouping by status of
 * the subtree minus theirs — a few numbers, never the tree's rows. The root
 * itself is in its own tree; its own status is taken back out.
 */
export function SupervisorDoneCount({ rootId }: { rootId: string }) {
  // The open tasks below the root that state their own mandate — the
  // candidates; which of them are supervisors is read off the mandate
  // definitions' lineage, as for the root.
  const stated = useLive(taskWindow, {
    columns: [mandateColumns],
    where: {
      "tasks_ext_mandate.chain": { hasAny: [rootId] },
      "tasks_ext_mandate.stated": true,
      status: { notIn: [...SETTLED_STATUSES] },
    },
    limit: MAX_OPEN_SUBSUPERVISORS,
  });
  const definitions = useLive(mandateDefinitions);
  const open = useMemo(
    () =>
      mapResource(
        combineResources({ stated, definitions }),
        ({ stated: rows, definitions: defs }) =>
          rows
            .filter((row) => {
              if (row.id === rootId) return false;
              const mandate = mandateColumns.carried(row);
              return (
                mandate !== undefined &&
                mandate.mandateId !== null &&
                mandateIsKindOf(defs, mandate.mandateId, supervisorMandate)
              );
            })
            .map((row) => row.id),
      ),
    [stated, definitions, rootId],
  );
  if (open.status === "loading") return null;
  if (open.status === "error")
    return (
      <ResourceErrorInline
        variant="icon"
        subject="the supervisor's open sub-supervisors"
        error={open.error}
        refetch={open.refetch}
      />
    );
  if (stated.status === "ready" && stated.canGrow)
    throw new Error(
      `SupervisorDoneCount: task ${rootId} has more than ${MAX_OPEN_SUBSUPERVISORS} open tasks stating a mandate below it; the count would be wrong`,
    );
  return <DoneCountBadge rootId={rootId} openSubSupervisors={open.data} />;
}

/** The badge over the root's subtree minus the open sub-supervisors' subtrees. */
function DoneCountBadge({
  rootId,
  openSubSupervisors,
}: {
  rootId: string;
  openSubSupervisors: readonly string[];
}) {
  const groups = useLive(taskWindow, {
    columns: [mandateColumns],
    groupBy: "status",
    where:
      openSubSupervisors.length === 0
        ? { [CHAIN]: { hasAny: [rootId] } }
        : {
            and: [
              { column: CHAIN, op: "hasAny", operand: [rootId] },
              {
                column: CHAIN,
                op: "hasNone",
                operand: [...openSubSupervisors],
              },
            ],
          },
  });
  // The root is in its own tree (its mandate's source is itself); its status
  // is taken back out of its group.
  const root = useTask(rootId);
  if (groups.status === "loading" || root.status === "loading") return null;
  if (root.status === "error")
    return (
      <ResourceErrorInline
        variant="icon"
        subject="the supervisor's task"
        error={root.error}
        refetch={root.refetch}
      />
    );
  if (groups.status === "error")
    return (
      <ResourceErrorInline
        variant="icon"
        subject="the supervisor's done count"
        error={groups.error}
        refetch={groups.refetch}
      />
    );
  const rootStatus = root.data?.status;
  const countOf = (status: string) =>
    (groups.data.find((g) => g.value === status)?.count ?? 0) -
    (status === rootStatus ? 1 : 0);
  const total =
    groups.data.reduce((n, g) => n + g.count, 0) - (root.data ? 1 : 0);
  const done = countOf("done");
  const dropped = countOf("dropped");
  const open = total - done - dropped;
  const tooltip = [
    `${done} done`,
    open > 0 && `${open} open`,
    dropped > 0 && `${dropped} dropped`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Badge
      shape="pill"
      tooltip={tooltip}
      icon={
        <svg viewBox="0 0 14 14" aria-hidden className="size-3 -rotate-90">
          <circle
            cx="7"
            cy="7"
            r={R}
            fill="none"
            strokeWidth="2.2"
            className="stroke-muted-foreground/30"
          />
          <circle
            cx="7"
            cy="7"
            r={R}
            fill="none"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={`${total === 0 ? 0 : (done / total) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
            className="stroke-success"
          />
        </svg>
      }
    >
      {done}
    </Badge>
  );
}
