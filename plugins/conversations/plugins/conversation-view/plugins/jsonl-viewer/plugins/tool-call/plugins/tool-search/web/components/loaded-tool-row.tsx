import type { ToolSpec } from "@plugins/conversations/plugins/transcript-source/core";
import type { ToolName } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import {
  ToolNameLabel,
  ToolSection,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  Collapsible,
  CollapsibleChevron,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@plugins/primitives/plugins/collapsible/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Markdown } from "@plugins/primitives/plugins/markdown/web";
import { HighlightedCode } from "@plugins/primitives/plugins/syntax-highlight/web";

/** The description's first non-empty line — what the folded row shows. */
function firstLine(text: string): string {
  return text.split("\n").find((l) => l.trim() !== "") ?? "";
}

/**
 * One tool a search loaded, as a row: its name and the first line of its
 * description; clicking it opens the tool's spec — the whole description and
 * the input schema the model was sent. `spec` is undefined while no request
 * shape listing the tool has been read (the model call after the search).
 */
export function LoadedToolRow({
  tool,
  spec,
}: {
  tool: ToolName;
  spec: ToolSpec | undefined;
}) {
  return (
    <Collapsible>
      <CollapsibleTrigger
        className="w-full gap-xs rounded-md text-caption text-muted-foreground hover:bg-accent hover:text-foreground"
        title={tool.id}
      >
        <CollapsibleChevron className="size-3" />
        <span className="font-mono text-foreground">
          <ToolNameLabel tool={tool} />
        </span>
        {spec && (
          <Text as="span" variant="caption">
            {firstLine(spec.description)}
          </Text>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent>
        {spec ? (
          <ToolSpecBody spec={spec} />
        ) : (
          <Text as="p" variant="caption" tone="faint" className="italic">
            No spec in the transcript yet: it is read from the model call made
            after the search.
          </Text>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ToolSpecBody({ spec }: { spec: ToolSpec }) {
  const schema = JSON.stringify(spec.inputSchema, null, 2);
  return (
    <Stack gap="xs">
      <ToolSection label="Description" copyText={spec.description}>
        <Scroll className="max-h-72">
          <Text as="div" variant="caption">
            <Markdown untrusted>{spec.description}</Markdown>
          </Text>
        </Scroll>
      </ToolSection>
      <ToolSection label="Input schema" copyText={schema}>
        <Scroll className="max-h-72">
          <HighlightedCode code={schema} lang="json" wrap />
        </Scroll>
      </ToolSection>
    </Stack>
  );
}
