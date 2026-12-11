import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  ImportDeckView,
  ReadDeckView,
  WriteDeckView,
} from "../../web/components/deck-tool-views";
import { DECK_TOOL_CALLS } from "./calls";

/** Every outcome of the three deck tools, as the transcript draws them. */
export default function DeckToolCardsExhibit() {
  return (
    <Stack gap="md">
      {DECK_TOOL_CALLS.map((c) => {
        const event = {
          kind: "tool-call" as const,
          at: "2026-12-11T10:00:00.000Z",
          toolUseId: `toolu_${c.tool}_${c.key}`,
          name: `mcp__equin__flashcards_${c.tool}`,
          result: {
            at: "2026-12-11T10:00:01.000Z",
            content: c.text,
            ...(c.isError ? { isError: true } : {}),
          },
        };
        return (
          <Stack key={event.toolUseId} gap="xs">
            <Text variant="caption" tone="muted">
              {c.label}
            </Text>
            {c.tool === "read_deck" ? (
              <ReadDeckView event={event} input={c.input} />
            ) : c.tool === "write_deck" ? (
              <WriteDeckView event={event} input={c.input} />
            ) : (
              <ImportDeckView event={event} input={c.input} />
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}
