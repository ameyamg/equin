import type { ReactNode } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import type { SpaceStep } from "@plugins/primitives/plugins/css/plugins/space-ramp/core";
import type { IsStandIn } from "../../core";
import {
  useRowFold,
  type RowFoldTriggerProps,
  type UseRowFoldOptions,
} from "./use-row-fold";

/** What a row of a `RowFoldColumn` is handed beside its item. */
export interface RowFoldColumnRowBase<T> {
  /** The row's place in `drawn`. */
  index: number;
  /** The rows drawn: `items` plus those still folding away, in their old
   *  places. */
  drawn: readonly T[];
}

/** A row of a column with disclosures: it also gets their triggers. */
export interface RowFoldColumnRowWithDisclosures<
  T,
> extends RowFoldColumnRowBase<T> {
  /** The trigger of the disclosure `key` names (`useRowFold().disclosure`):
   *  spread it on the control that opens and closes it. */
  disclosure: (key: string) => RowFoldTriggerProps;
}

export type RowFoldColumnRow<T, O extends ReadonlySet<string> | undefined> =
  O extends ReadonlySet<string>
    ? RowFoldColumnRowWithDisclosures<T>
    : RowFoldColumnRowBase<T>;

export interface RowFoldColumnProps<
  T,
  O extends ReadonlySet<string> | undefined,
> {
  /** The rows as the owner flattened them — closed ones already gone. */
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  /** The open disclosures `items` were flattened under (`useRowFold`). Given,
   *  each row is handed the triggers of its disclosures. */
  openKeys: O;
  isStandIn?: IsStandIn<T>;
  query?: string;
  listedElsewhere?: ReadonlySet<string>;
  /** Space between two rows. */
  gap: SpaceStep;
  /** The column's own box (padding, its place in its parent). */
  className?: string;
  /** One row's content; the column wraps it in the row's fold box. */
  children: (item: T, row: RowFoldColumnRow<T, O>) => ReactNode;
}

/**
 * A plain (unwindowed) column of rows that folds: rows a disclosure reveals
 * grow in, rows it hides fold out, rows leaving under the same `query` fold
 * out too (`useRowFold`). It owns what a hand-drawn fold forgets: the host,
 * the box of each row carrying its `rowProps`, drawing `fold.items` (the rows
 * folding away included) — and hands each row its disclosures' triggers, so
 * a trigger always reads the open set the rows were drawn from.
 *
 * A renderer that places rows itself (a window, a grid) calls `useRowFold`.
 */
export function RowFoldColumn<T, O extends ReadonlySet<string> | undefined>({
  items,
  getKey,
  openKeys,
  isStandIn,
  query,
  listedElsewhere,
  gap,
  className,
  children,
}: RowFoldColumnProps<T, O>): ReactNode {
  const options: UseRowFoldOptions<T> = {
    items,
    getKey,
    openKeys,
    isStandIn,
    query,
    listedElsewhere,
  };
  const fold = useRowFold(options);
  const disclosure =
    "disclosure" in fold
      ? (fold.disclosure as (key: string) => RowFoldTriggerProps)
      : undefined;
  return (
    <Stack gap={gap} className={className} {...fold.hostProps}>
      {fold.items.map((item, index) => {
        const key = getKey(item, index);
        const row = (
          disclosure === undefined
            ? { index, drawn: fold.items }
            : { index, drawn: fold.items, disclosure }
        ) as RowFoldColumnRow<T, O>;
        return (
          <div key={key} {...fold.rowProps(key)}>
            {children(item, row)}
          </div>
        );
      })}
    </Stack>
  );
}
