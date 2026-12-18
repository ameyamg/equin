import { useState, type ReactNode } from "react";
import {
  FoldMotion,
  useCollapsible,
} from "@plugins/primitives/plugins/collapsible/web";
import {
  Fill,
  fillClasses,
} from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { RowFoldColumn } from "../../web";

/**
 * The fold shapes that hold a scroller's position today, each at the end of
 * a scroller of its own (three columns, the screen's height), so each can be
 * pressed with its scroller scrolled to its end — where the hold's room
 * matters — or anywhere above it:
 *
 *  - `section-end`: a collapsible section (`useCollapsible` + `FoldMotion`),
 *    open, the scroller's last child; its header folds it.
 *  - `show-fewer`: rows, the last half in a `FoldMotion`, a "Show fewer"
 *    button below them that folds that half away.
 *  - `done`: a flat list (`RowFoldColumn` with a `query`): each row's Done
 *    takes it out of the list, so it folds out as a departure.
 *
 * Each column is `[data-stage="<name>"]`; its scroller is the `<Scroll>`
 * inside it, owned by auto-scroll's scroll owner (an owned `<Scroll>`). Drives `dom/auto-scroll/e2e/anchor-invariant.ts`.
 */
export default function ScrollerFoldsExhibit(): ReactNode {
  return (
    <Stack direction="row" gap="md" className="h-dvh p-md">
      <Column stage="section-end" title="A section at the end">
        <Filler count={30} />
        <SectionAtEnd />
      </Column>
      <Column stage="show-fewer" title="Show fewer below its rows">
        <Filler count={24} />
        <ShowFewer />
      </Column>
      <Column stage="done" title="A row leaving (Done)">
        <DoneList />
      </Column>
    </Stack>
  );
}

function Column({
  stage,
  title,
  children,
}: {
  stage: string;
  title: string;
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
      <Scroll fill>
        <Stack gap="none" className="px-md pb-md">
          {children}
        </Stack>
      </Scroll>
    </Stack>
  );
}

function Entry({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="py-sm">
      <Text variant="body">{children}</Text>
    </div>
  );
}

function Filler({ count }: { count: number }): ReactNode {
  return Array.from({ length: count }, (_, i) => (
    <Entry key={i}>Filler row {i + 1}</Entry>
  ));
}

function SectionAtEnd(): ReactNode {
  const section = useCollapsible({ defaultOpen: true });
  return (
    <div>
      <button
        {...section.triggerProps}
        data-press="section-end"
        className="w-full rounded-sm py-sm text-left font-semibold hover:bg-hover-fill"
      >
        Details {section.open ? "▾" : "▸"}
      </button>
      <FoldMotion {...section.contentProps}>
        <Stack gap="none">
          {Array.from({ length: 12 }, (_, i) => (
            <Entry key={i}>Detail line {i + 1}</Entry>
          ))}
        </Stack>
      </FoldMotion>
    </div>
  );
}

function ShowFewer(): ReactNode {
  const more = useCollapsible({ defaultOpen: true });
  return (
    <div>
      {Array.from({ length: 6 }, (_, i) => (
        <Entry key={i}>Item {i + 1}</Entry>
      ))}
      <FoldMotion {...more.contentProps}>
        <Stack gap="none">
          {Array.from({ length: 10 }, (_, i) => (
            <Entry key={i}>Item {i + 7}</Entry>
          ))}
        </Stack>
      </FoldMotion>
      <button
        {...more.triggerProps}
        data-press="show-fewer"
        className="w-full rounded-sm py-sm text-left text-muted-foreground hover:bg-hover-fill"
      >
        {more.open ? "Show fewer" : "Show 10 more"}
      </button>
    </div>
  );
}

const TASKS = Array.from({ length: 40 }, (_, i) => `task-${i + 1}`);

function DoneList(): ReactNode {
  const [tasks, setTasks] = useState<readonly string[]>(TASKS);
  return (
    <RowFoldColumn
      items={tasks}
      getKey={(t) => t}
      openKeys={undefined}
      // One window of rows that never changes: a row missing from the next
      // list left it (a departure), so it folds out.
      query="tasks"
      gap="none"
    >
      {(t) => (
        <Line data-row-key={t} className="gap-md py-xs">
          <Fill>
            <Text variant="body">Task {t.slice(5)}</Text>
          </Fill>
          <Button
            variant="outline"
            data-press={`done:${t}`}
            onClick={() => setTasks((all) => all.filter((x) => x !== t))}
          >
            Done
          </Button>
        </Line>
      )}
    </RowFoldColumn>
  );
}
