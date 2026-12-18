import { useMemo, useState, type ReactNode } from "react";
import {
  Fill,
  fillClasses,
} from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { VirtualRows } from "../../web";

/**
 * Windowed rows (`VirtualRows`) in scrollers the scroll owner owns
 * (`<Scroll own>`), in the shapes where the window and the owner must be one
 * writer. Drives `dom/auto-scroll/e2e/anchor-invariant.ts`:
 *
 *  - `groups`: eight groups of rows of three heights (one, two or three
 *    lines — the window's estimate is the first row's, so most are measured
 *    larger), folding through row-fold (`openKeys`). A header's fold button
 *    folds its group; its "Open above" opens every folded group before it
 *    (rows land above the reader, first measured there). Each row's "Grow
 *    above" adds two lines to every row before it (rows above the viewport
 *    resize).
 *  - `long`: 600 rows of the same three heights, nothing to press — a reader
 *    wheeling up through rows the window never drew measures them above
 *    what they read.
 *  - `long-unowned`: the same list in a scroller the owner does not own
 *    (react-virtual compensates for itself): the baseline a scroll's cost is
 *    compared against.
 *
 * Each column is `[data-stage="<name>"]`; its scroller is the `<Scroll>`
 * inside it.
 */
export default function OwnedWindowExhibit(): ReactNode {
  return (
    <Stack direction="row" gap="md" className="h-dvh p-md">
      <Column stage="groups" title="Groups folding, rows growing above">
        <Groups />
      </Column>
      <Column stage="long" title="Rows measured as the reader scrolls up">
        <Long />
      </Column>
      <Column stage="long-unowned" title="The same, not owned" own={false}>
        <Long />
      </Column>
    </Stack>
  );
}

function Column({
  stage,
  title,
  own = true,
  children,
}: {
  stage: string;
  title: string;
  own?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <Stack
      gap="sm"
      className={cn(
        fillClasses("x"),
        "min-h-0 rounded-md border border-border",
      )}
      data-stage={stage}
    >
      <Text variant="label" className="px-md pt-sm font-semibold">
        {title}
      </Text>
      {/* Owned by the scroll owner (opt-in while it rolls out, plan task 4). */}
      <Scroll
        fill
        own={own}
        unowned={own ? undefined : { why: "test-control" }}
      >
        <div className="px-md pb-md">{children}</div>
      </Scroll>
    </Stack>
  );
}

/** One, two or three lines: most rows differ from the first one measured. */
const linesOf = (n: number): number => 1 + ((n * 7) % 3);

function Lines({ count, label }: { count: number; label: string }): ReactNode {
  return (
    <Stack gap="none">
      <Text variant="body">{label}</Text>
      {Array.from({ length: count - 1 }, (_, i) => (
        <Text key={i} variant="caption" className="text-muted-foreground">
          More of {label}, line {i + 2}
        </Text>
      ))}
    </Stack>
  );
}

type Item =
  | { kind: "group"; key: string; group: number }
  | { kind: "row"; key: string; group: number; n: number };

const GROUPS = 8;
const PER_GROUP = 14;

function Groups(): ReactNode {
  // Groups 2 and 3 start folded: "Open above" from a later group lands their
  // rows above the reader.
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        Array.from({ length: GROUPS }, (_, g) => `g${g + 1}`).filter(
          (k) => k !== "g2" && k !== "g3",
        ),
      ),
  );
  // Every row before this item index has two more lines.
  const [grownBefore, setGrownBefore] = useState(0);
  const all = useMemo(() => {
    const out: Item[] = [];
    for (let g = 1; g <= GROUPS; g++) {
      out.push({ kind: "group", key: `g${g}`, group: g });
      for (let r = 1; r <= PER_GROUP; r++)
        out.push({ kind: "row", key: `g${g}-r${r}`, group: g, n: r });
    }
    return out;
  }, []);
  const items = useMemo(
    () => all.filter((it) => it.kind === "group" || open.has(`g${it.group}`)),
    [all, open],
  );
  const indexOf = useMemo(
    () => new Map(all.map((it, i) => [it.key, i])),
    [all],
  );
  return (
    <VirtualRows
      items={items}
      estimateSize={32}
      getKey={(it) => it.key}
      openKeys={open}
    >
      {(it) =>
        it.kind === "group" ? (
          <Line className="gap-sm py-sm">
            <Fill>
              <Text variant="body" className="font-semibold">
                Group {it.group}
              </Text>
            </Fill>
            <Button
              variant="outline"
              data-press={`open-above:${it.key}`}
              onClick={() =>
                setOpen((prev) => {
                  const next = new Set(prev);
                  for (let g = 1; g < it.group; g++) next.add(`g${g}`);
                  return next;
                })
              }
            >
              Open above
            </Button>
            <Button
              variant="outline"
              data-press={`fold:${it.key}`}
              onClick={() =>
                setOpen((prev) => {
                  const next = new Set(prev);
                  if (next.has(it.key)) next.delete(it.key);
                  else next.add(it.key);
                  return next;
                })
              }
            >
              {open.has(it.key) ? "Fold" : "Unfold"}
            </Button>
          </Line>
        ) : (
          <Line className="gap-sm py-xs" data-row={it.key}>
            <Fill>
              <Lines
                count={
                  linesOf(it.n + it.group) +
                  (indexOf.get(it.key)! < grownBefore ? 2 : 0)
                }
                label={`Group ${it.group}, row ${it.n}`}
              />
            </Fill>
            <Button
              variant="outline"
              data-press={`grow:${it.key}`}
              onClick={() => setGrownBefore(indexOf.get(it.key)!)}
            >
              Grow above
            </Button>
          </Line>
        )
      }
    </VirtualRows>
  );
}

const LONG = Array.from({ length: 600 }, (_, i) => i + 1);

function Long(): ReactNode {
  return (
    <VirtualRows items={LONG} estimateSize={32} getKey={(n) => `l${n}`}>
      {(n) => (
        <div className="py-xs" data-row={`l${n}`}>
          <Lines count={linesOf(n)} label={`Row ${n}`} />
        </div>
      )}
    </VirtualRows>
  );
}
