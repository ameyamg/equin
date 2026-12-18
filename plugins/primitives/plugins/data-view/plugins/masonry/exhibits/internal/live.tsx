import { useState, type ReactNode } from "react";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { mulberry32 } from "@plugins/packages/plugins/seeded-random/core";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  EXHIBIT_NOW,
  LIVE,
  PicturesExhibit,
  picture,
  pictures,
  type Picture,
} from "./pictures";

const START = pictures(90, 2, 5);

/**
 * A gallery that changes while it is read, as a newest-first gallery does
 * while pictures are generated: Generate puts new pictures at its head (one,
 * or a batch of four), Remove newest takes the head away, and a click on a
 * picture removes it. Scrolled down, nothing on screen moves; at the top, the
 * new pictures show there.
 */
export function MasonryLive(): ReactNode {
  const [rows, setRows] = useState<Picture[]>(START);
  const [made, setMade] = useState(0);
  const [rand] = useState(() => mulberry32(77));
  const generate = (count: number) => {
    const fresh = Array.from({ length: count }, (_, i) =>
      picture(
        `new${made + count - 1 - i}`,
        // Newer than every picture so far, the batch's first the newest.
        new Date(EXHIBIT_NOW + (made + count - i) * 60_000),
        rand,
      ),
    );
    setMade(made + count);
    setRows((r) => [...fresh, ...r]);
  };
  return (
    <Stack gap="sm">
      <Inline gap="sm" align="center">
        <Button onClick={() => generate(1)}>Generate 1</Button>
        <Button onClick={() => generate(4)}>Generate 4</Button>
        <Button
          variant="outline"
          onClick={() => setRows((r) => newestFirst(r).slice(1))}
        >
          Remove newest
        </Button>
        <Text variant="caption" className="text-muted-foreground">
          {`${rows.length} pictures · click one to remove it`}
        </Text>
      </Inline>
      <PicturesExhibit
        rows={rows}
        storageKey={LIVE}
        onActivate={(p) => setRows((r) => r.filter((x) => x.id !== p.id))}
      />
    </Stack>
  );
}

function newestFirst(rows: Picture[]): Picture[] {
  return [...rows].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );
}

/**
 * The live gallery in a scroller of its own nobody owns: masonry's own
 * keeping (`keepInPlaceAfter`) is what holds the reader here — the baseline
 * `e2e/live-inserts.ts` runs by default. Its own box, since the exhibit stage
 * around it is owned. Goes with the old compensators (stage 3).
 */
export default function MasonryLiveExhibit(): ReactNode {
  return (
    <Scroll
      unowned={{ why: "test-control", task: "task-1797538775-gp8lt5" }}
      className="h-dvh"
    >
      <MasonryLive />
    </Scroll>
  );
}
