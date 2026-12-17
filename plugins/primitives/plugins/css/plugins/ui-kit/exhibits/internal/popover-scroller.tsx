import { useState, type ReactNode } from "react";
import { Button, Popover, PopoverContent, PopoverTrigger } from "../../web";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";

const ALL = 40;
const FEWER = 12;

/**
 * A popover held open whose panel scrolls — ui-kit's own scroller, owned by
 * the scroll owner (`OverlayPanel`) — holding 40 rows and, at the end, a
 * Show fewer that drops all but the first 12 rows ABOVE itself. Scrolled to
 * the end and pressed, the content shrinks under the reader: an unowned
 * panel clamps its offset and slides the button down; owned, it stays under
 * the pointer (the room marker holds the end). Drives
 * `dom/auto-scroll/e2e/anchor-invariant.ts`'s `popover-show-fewer`.
 *
 * The panel is `[data-exhibit-popover]`. An exhibit, not a working copy:
 * nothing is written.
 */
export default function PopoverScrollerExhibit(): ReactNode {
  const [all, setAll] = useState(true);
  const rows = all ? ALL : FEWER;
  return (
    <Inset pad="xl">
      <Popover open modal={false}>
        <PopoverTrigger render={<Button variant="secondary" />}>
          Rows
        </PopoverTrigger>
        <PopoverContent
          data-exhibit-popover=""
          maxHeight="xl"
          aria-label="Rows"
        >
          <Stack gap="sm">
            {Array.from({ length: rows }, (_, i) => (
              <Text key={i} data-row-key={`row-${i}`}>
                Row {i + 1}: a line of fixture text in a scrolling popover
              </Text>
            ))}
            <Button
              variant="secondary"
              aria-label={all ? "Show fewer" : "Show all"}
              onClick={() => setAll((v) => !v)}
            >
              {all ? "Show fewer" : "Show all"}
            </Button>
          </Stack>
        </PopoverContent>
      </Popover>
    </Inset>
  );
}
