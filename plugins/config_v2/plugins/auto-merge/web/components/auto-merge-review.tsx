import { useMemo, useState, type ReactNode } from "react";
import {
  EndpointError,
  getEndpointErrorMessage,
  useEndpointMutation,
} from "@plugins/infra/plugins/endpoints/web";
import type { FieldsRecord } from "@plugins/fields/core";
import { recordMerges, type MergePath } from "@plugins/config_v2/core";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { yieldClass } from "@plugins/primitives/plugins/css/plugins/yield/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { RelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import { DeveloperMark } from "@plugins/audience/plugins/developer-mark/web";
import {
  RowFoldColumn,
  type RowFoldTriggerProps,
} from "@plugins/primitives/plugins/virtual-rows/plugins/row-fold/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import {
  acknowledgeAutoMerge,
  PAIR_COLUMNS,
  placementSummary,
  prepareReviewDiff,
  resolveAutoMergeField,
  reviewDiffRows,
  THREE_COLUMNS,
  undoAutoMerge,
  UPDATE_COLUMNS,
  type AutoMergeStateView,
  type ReviewAttention,
  type ReviewCell,
  type ReviewRow,
} from "../../core";
import { useAnnounceRefused } from "./undo-refused";
import "./auto-merge-review.css";

/** The diff's column count: the grid's own min-width and every row's track list. */
const amrColumnsVar = defineScriptVar({
  name: "--amr-n",
  reach: "subtree",
  why: "the grid's rows (.amr-row, .amr-colhead, .amr-subhead) lay out their columns from it",
});

/** A row's nesting depth: the indent of its cells. */
const amrDepthVar = defineScriptVar({
  name: "--amr-d",
  reach: "subtree",
  why: "a sub-heading's cells (.amr-subhead > div) indent from the depth written on the sub-heading",
});

// Two columns are your file (before and after the merge), two are the
// shipped defaults (before and after the update): say which in each name.
const COLUMN_LABELS = {
  y: "Yours, as last reviewed",
  r: "Yours, after the merge",
  b: "Default, before the update",
  t: "Default, after the update",
} as const;

type BothAttention = Extract<ReviewAttention, { kind: "both" }>;

/**
 * What the diff shows beside your file before and after: nothing more, the
 * update's new default (diffed against the result), or the update itself
 * (its old default against its new one).
 */
type Extra = "none" | "new-default" | "update";
const EXTRA_COLUMNS = {
  none: PAIR_COLUMNS,
  "new-default": THREE_COLUMNS,
  update: UPDATE_COLUMNS,
} as const;

const EDITED_SINCE =
  "You changed this field since the merge; a review choice would discard that change.";

/**
 * The developer's review of one config's automatic merge, above its fields in
 * Settings → Config (proto-1795548350-4fn5k4): when it merged and what needs
 * a look, Undo merge and Looks good, then a JSON-aware side-by-side diff of
 * the user's file before the update against the file after the merge
 * (`prepareReviewDiff` / `reviewDiffRows`, core). Every object and list
 * folds; unchanged ones start folded. A value both sides changed carries the
 * update's own change under it with Use update's / Keep mine; a value the
 * update dropped says why. Optionally a third column, the update's new
 * default, or two, the update's own change (old default → new default) —
 * which is how a merge that left your file as it was explains itself.
 *
 * Shown for a current merge and one the user edited since (whose edited
 * fields refuse a choice); nothing once undone or superseded.
 */
export function AutoMergeReview({
  storePath,
  scopeId,
  state,
  fields,
}: {
  storePath: string;
  scopeId: string | undefined;
  state: NonNullable<AutoMergeStateView>;
  /** The descriptor's fields: labels, defaults and nesting of the diff. */
  fields: FieldsRecord;
}) {
  const { record, status, editedFields } = state;
  const target = { storePath, ...(scopeId ? { scopeId } : {}) };
  const toast = useToast();
  const announceRefused = useAnnounceRefused();
  const undo = useEndpointMutation(undoAutoMerge, {
    onSuccess: ({ refused }) => announceRefused(refused),
  });
  const ack = useEndpointMutation(acknowledgeAutoMerge);
  // Refusals are answered here, naming the value (the global toast cannot).
  const resolve = useEndpointMutation(resolveAutoMergeField, {
    meta: { suppressError: true },
  });
  const [extra, setExtra] = useState<Extra>("none");
  const [mode, setMode] = useState<"auto" | "all" | "none">("auto");
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  const prepared = useMemo(
    () => prepareReviewDiff(record, fields),
    [record, fields],
  );
  const cols = EXTRA_COLUMNS[extra];
  // With the new default shown, the attention row carries its choice on it.
  const choiceColumn =
    cols.length > 2 ? cols.findIndex((c) => c.side === "t") : -1;
  const rows = useMemo(
    () =>
      reviewDiffRows(
        prepared,
        cols,
        (id, auto) =>
          opened[id] ??
          (mode === "all" ? true : mode === "none" ? false : auto),
      ),
    [prepared, cols, opened, mode],
  );
  // The open folds the rows were drawn under, keyed by the row that opens
  // each (a fold's first row stays drawn either way): what the row fold
  // reads a toggle from, and every chevron's aria-expanded.
  const openKeys = useMemo(
    () =>
      new Set(
        rows.flatMap((r) =>
          r.kind === "line" && r.toggle?.open ? [r.key] : [],
        ),
      ) as ReadonlySet<string>,
    [rows],
  );
  const toggle = (id: string, open: boolean) =>
    setOpened((o) => ({ ...o, [id]: open }));

  const choose = (attn: BothAttention): Promise<void> => {
    const path: MergePath = attn.path;
    return resolve
      .mutateAsync({
        body: {
          ...target,
          recordId: record.id,
          path: [...path],
          choice: attn.adopted ? "mine" : "new-default",
        },
      })
      .then(
        () => undefined,
        (err: unknown) => {
          if (!(err instanceof EndpointError)) throw err;
          toast({
            type: "config-auto-merge-review",
            category: "other",
            title: `Review choice on "${path.join(".")}" refused`,
            description: getEndpointErrorMessage(err),
            variant: "error",
          });
        },
      );
  };
  const choiceButton = (attn: BothAttention, className: string) => {
    const edited = editedFields.includes(attn.path[0]!);
    return (
      <Button
        variant="ghost"
        className={className}
        disabled={edited}
        tooltip={edited ? EDITED_SINCE : undefined}
        onClick={() => choose(attn)}
      >
        {attn.adopted ? "Keep mine" : "Use update's"}
      </Button>
    );
  };

  const reviewed = record.acknowledgedAt !== undefined;
  const { both, adopted, dropped } = prepared.counts;
  const kept = both - adopted;
  const attnLine = [
    kept > 0 &&
      `${kept} ${kept === 1 ? "value" : "values"} you both changed — yours kept`,
    adopted > 0 && `${adopted} took the update's`,
    dropped > 0 && `${dropped} of yours dropped`,
  ]
    .filter(Boolean)
    .join(" · ");
  const placement = placementSummary(record.placement);
  // Every merge since the config was last reviewed: the diff and Undo start
  // from before the first of them.
  const merges = recordMerges(record);

  return (
    <Stack gap="sm" className={cn("amr", yieldClass("x"))}>
      <Stack direction="row" gap="md" align="start" wrap>
        <Fill>
          <Text as="div" variant="caption" tone="muted" className="amr-sub">
            <code>{storePath}</code> ·{" "}
            {merges.length > 1 ? (
              <>
                {merges.length} updates merged since your last review, the
                latest{" "}
              </>
            ) : (
              "merged "
            )}
            <RelativeTime date={new Date(record.mergedAt)} />
            {status === "edited" && " · edited since"}
            {attnLine && (
              <>
                {" · "}
                <span className="amr-attn-text">{attnLine}</span>
              </>
            )}{" "}
            <DeveloperMark />
          </Text>
          {merges.length > 1 && (
            <Text as="div" variant="caption" tone="muted">
              {merges.map((m, i) => (
                <span key={m.id}>
                  {i > 0 && " · "}
                  <RelativeTime date={new Date(m.mergedAt)} />
                  {m.decisions.length > 0 &&
                    ` (${m.decisions.length} note${m.decisions.length === 1 ? "" : "s"})`}
                  {m.editedFields.length > 0 &&
                    `, after you changed ${m.editedFields.join(", ")}`}
                </span>
              ))}
            </Text>
          )}
          {placement !== null && (
            <Text as="div" variant="caption" tone="muted">
              {placement}
            </Text>
          )}
        </Fill>
        <Stack direction="row" gap="sm" align="center">
          {reviewed && (
            <Text variant="body" tone="muted">
              Reviewed
            </Text>
          )}
          <Button
            variant="outline"
            loading={undo.isPending}
            disabled={status !== "current"}
            tooltip={
              status === "current"
                ? merges.length > 1
                  ? `Put your file back as you last reviewed it, before these ${merges.length} updates: the config is a conflict again.`
                  : "Put the pre-merge override back: the config is a conflict again."
                : "You changed this config since the merge; Undo would discard that change."
            }
            onClick={() => undo.mutate({ body: { targets: [target] } })}
          >
            Undo merge
          </Button>
          {!reviewed && (
            <Button
              loading={ack.isPending}
              onClick={() =>
                ack.mutate({ body: { ...target, recordId: record.id } })
              }
            >
              Looks good
            </Button>
          )}
        </Stack>
      </Stack>
      <div className="amr-tools">
        <button
          type="button"
          className="amr-tool"
          onClick={() =>
            setExtra((v) => (v === "new-default" ? "none" : "new-default"))
          }
        >
          {extra === "new-default" ? "Hide new default" : "Show new default"}
        </button>
        <button
          type="button"
          className="amr-tool"
          onClick={() => setExtra((v) => (v === "update" ? "none" : "update"))}
        >
          {extra === "update" ? "Hide the update" : "Show the update"}
        </button>
        <button
          type="button"
          className="amr-tool"
          onClick={() => {
            setMode(mode === "all" ? "none" : "all");
            setOpened({});
          }}
        >
          {mode === "all" ? "Collapse all" : "Expand all"}
        </button>
      </div>
      <div className="amr-diff">
        <Scroll axis="x">
          <div className="amr-grid" style={amrColumnsVar.style(cols.length)}>
            <div className="amr-colhead">
              <div />
              {cols.map((c) => (
                <div key={c.side}>{COLUMN_LABELS[c.side]}</div>
              ))}
            </div>
            {rows.length === 0 && (
              <div className="amr-empty">Nothing in your file changed.</div>
            )}
            {/* A column switch re-decides which folds start open (they
                compare the shown columns): a new set of rows, not a fold,
                so it starts a fold of its own. */}
            <RowFoldColumn
              key={extra}
              items={rows}
              getKey={rowKey}
              openKeys={openKeys}
              gap="none"
            >
              {(r, { disclosure }) => (
                <DiffRow
                  row={r}
                  trigger={disclosure(r.key)}
                  choiceColumn={choiceColumn}
                  toggle={toggle}
                  choice={choiceButton}
                />
              )}
            </RowFoldColumn>
          </div>
        </Scroll>
      </div>
    </Stack>
  );
}

const rowKey = (row: ReviewRow) => row.key;

const Chevron = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
    <path
      d="M2 3.5 5 6.5 8 3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

function DiffRow({
  row,
  trigger,
  choiceColumn,
  toggle,
  choice,
}: {
  row: ReviewRow;
  /** The fold's trigger for this row (read only when the row folds). */
  trigger: RowFoldTriggerProps;
  /** The column holding the update's new default, -1 when none is shown. */
  choiceColumn: number;
  toggle: (id: string, open: boolean) => void;
  choice: (attn: BothAttention, className: string) => ReactNode;
}) {
  const depth = amrDepthVar.style(row.depth);
  if (row.kind === "subhead")
    return (
      <div className="amr-subhead" style={depth}>
        <div />
        <div>Default, before the update</div>
        <div>
          The update changed it too
          {choice(row.attn, "amr-act")}
        </div>
      </div>
    );
  // The new default shown: the attention row carries its own choice, on the update's cell.
  const inline =
    choiceColumn >= 0 && row.attn?.kind === "both" ? row.attn : undefined;
  const t = row.toggle;
  return (
    <div
      className={cn(
        "amr-row",
        row.text && "is-text",
        row.attn && "is-attn",
        row.sub && "is-sub",
        row.subEnd && "is-subend",
      )}
    >
      <div
        className={cn("amr-g", t && "is-tog", t && !t.open && "is-closed")}
        onClick={t ? () => toggle(t.id, !t.open) : undefined}
        {...(t ? trigger : {})}
        role={t ? "button" : undefined}
        aria-label={t ? (t.open ? "Collapse" : "Expand") : undefined}
      >
        {t && <Chevron />}
      </div>
      {row.cells.map((c, ci) => (
        <Cell
          key={ci}
          cell={c}
          style={depth}
          label={row.label}
          action={
            inline && ci === choiceColumn
              ? choice(inline, "amr-inline-act")
              : null
          }
        />
      ))}
    </div>
  );
}

function Cell({
  cell,
  style,
  label,
  action,
}: {
  cell: ReviewCell;
  style: React.CSSProperties;
  label: string | undefined;
  action: ReactNode;
}) {
  if (cell.kind === "absent")
    return <div className="amr-c is-absent" style={style} />;
  if (cell.kind === "gap")
    return <div className="amr-c is-gap" style={style} />;
  if (cell.kind === "note")
    return (
      <div className="amr-c is-note" style={style}>
        {cell.text}
      </div>
    );
  return (
    <div className={cn("amr-c", cell.tint && `is-${cell.tint}`)} style={style}>
      {action}
      {cell.moved && (
        <span
          className="amr-moved"
          title={
            cell.moved.after === null
              ? "Moved: here it comes first"
              : `Moved: here it comes after ${cell.moved.after}`
          }
        >
          ⇅
        </span>
      )}
      {cell.segs.map((s, i) => (
        <span
          key={i}
          title={s.key ? label : undefined}
          className={cn(
            s.key && "amr-k",
            s.hl && `amr-hl-${s.hl}`,
            s.faint && "amr-faint",
          )}
        >
          {s.t}
        </span>
      ))}
    </div>
  );
}
