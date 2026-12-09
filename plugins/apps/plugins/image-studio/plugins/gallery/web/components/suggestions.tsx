import type { ReactNode } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { usePromptDraft } from "../internal/prompt-draft";

const SUGGESTIONS = [
  "A treehouse reading nook at golden hour",
  "Paper boat app icon, soft gradient",
  "Ceramic mug on linen, studio light",
  "Watercolor map of an imaginary island",
] as const;

/** An empty gallery: "What should we make?" and prompts to start from, each filling the prompt bar. */
export function SuggestionsEmptyState(): ReactNode {
  const { suggest } = usePromptDraft();
  return (
    <Center className="studio-empty-room">
      <Stack gap="md" align="center" className="studio-empty">
        <Text as="h2" variant="title">
          What should we make?
        </Text>
        <Cluster justify="center">
          {SUGGESTIONS.map((s) => (
            <Button
              key={s}
              variant="outline"
              className="rounded-full text-muted-foreground"
              onClick={() => suggest(s)}
            >
              {s}
            </Button>
          ))}
        </Cluster>
      </Stack>
    </Center>
  );
}
