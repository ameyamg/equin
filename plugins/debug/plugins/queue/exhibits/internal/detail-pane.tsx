import type { ReactNode } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { SectionCard } from "@plugins/primitives/plugins/section-card/web";
import {
  CodeBlock,
  DetailHeader,
  JsonBlock,
  MetaCell,
  MetaGrid,
} from "../../web/components/detail-kit";

const STACK = Array.from(
  { length: 40 },
  (_, i) =>
    `    at step${i + 1} (plugins/debug/plugins/queue/server/internal/run-${i % 7}.ts:${10 + i}:${3 + (i % 9)})`,
).join("\n");

const PAYLOAD = {
  job: "deps.updates.check",
  attempt: 3,
  args: Array.from({ length: 24 }, (_, i) => ({
    key: `arg-${i + 1}`,
    value: i * 7,
  })),
};

/**
 * One section of the detail: a meta grid, an error with its stack (a code
 * block bounded at 16rem, scrolling inside the pane's scroller) and the
 * payload as JSON. Open in even sections, closed in odd ones.
 */
function Section({ n }: { n: number }): ReactNode {
  return (
    <SectionCard title={`Attempt ${n}`} defaultOpen={n % 2 === 0}>
      <Stack gap="md">
        <MetaGrid>
          <MetaCell label="Queue">jobs</MetaCell>
          <MetaCell label="Worker">worker-{n}</MetaCell>
          <MetaCell label="Took">{120 + n * 13} ms</MetaCell>
          <MetaCell label="Exit">failed</MetaCell>
        </MetaGrid>
        <CodeBlock
          label="Error"
          tone="destructive"
          text={`Error: attempt ${n} failed while the reader was reading it\n${STACK}`}
        />
        <JsonBlock label="Payload" value={PAYLOAD} />
      </Stack>
    </SectionCard>
  );
}

/**
 * The shape of the Debug app's detail panes (a queue job, a dead job, a
 * report, an MCP tool) and Settings' account and config details, without a
 * server: a `flow` body of folding section cards, meta grids and bounded
 * code blocks, in a scroller the scroll owner owns (their panes are
 * `PaneChrome ownScroll`, task 11 stage 2c). Drives the `detail-*` cases of
 * `dom/auto-scroll/e2e/anchor-invariant.ts`.
 *
 * The scroller (an owned `<Scroll>`, as the pane body `PaneChrome` renders;
 * no inset, which the scroll cases do not need) is inside
 * `[data-detail-pane]`; each card's head is its fold
 * trigger (`aria-expanded`).
 */
export default function DetailPaneExhibit(): ReactNode {
  return (
    <div className="h-dvh" data-detail-pane="">
      <Scroll own className="h-full">
        <Stack gap="md">
          <DetailHeader
            name="deps.updates.check#job-1797551466"
            badges={<Text tone="muted">12 attempts</Text>}
          />
          {Array.from({ length: 12 }, (_, i) => (
            <Section key={i} n={i + 1} />
          ))}
          <Text tone="muted">The end of the detail.</Text>
        </Stack>
      </Scroll>
    </div>
  );
}
