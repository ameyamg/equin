import type { ReactNode } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { useModelAccess } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import { usePromptDraft } from "../internal/prompt-draft";
import { ConnectScreen } from "./connect-screen";

const SUGGESTIONS = [
  "A treehouse reading nook at golden hour",
  "Paper boat app icon, soft gradient",
  "Ceramic mug on linen, studio light",
  "Watercolor map of an imaginary island",
] as const;

/**
 * An empty gallery (All, Mine), by what the Studio can make: with a model
 * connected, the suggestions; with none, the connect screen; on a host that
 * cannot generate, plain words (the dock's disabled field says why).
 */
export function MakeEmptyState(): ReactNode {
  const read = useModelAccess();
  switch (read.status) {
    case "loading":
      return <Loading variant="spinner" />;
    case "error":
      return <NoImageYet />;
    case "ready":
      if (!read.data.generation.available) return <NoImageYet />;
      return read.data.anyConnected ? (
        <SuggestionsEmptyState />
      ) : (
        <ConnectScreen access={read.data} />
      );
  }
}

/** An empty gallery where nothing can be made from here. */
function NoImageYet(): ReactNode {
  return (
    <Center className="studio-empty-room">
      <Text variant="body" tone="muted">
        No image yet.
      </Text>
    </Center>
  );
}

/** An empty gallery: "What should we make?" and prompts to start from, each filling the prompt bar. */
function SuggestionsEmptyState(): ReactNode {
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
