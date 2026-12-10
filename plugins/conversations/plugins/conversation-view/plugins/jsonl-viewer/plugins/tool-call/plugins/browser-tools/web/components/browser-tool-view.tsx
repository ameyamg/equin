import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import {
  ToolCallCard,
  ToolOutput,
  ToolSection,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { transcriptImage } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/core";
import type { TranscriptImage } from "@plugins/conversations/plugins/transcript-source/core";
import { AssetThumbnail } from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { HighlightedCode } from "@plugins/primitives/plugins/syntax-highlight/web";
import {
  browserToolOf,
  describeBrowserCall,
  type BrowserCallInput,
} from "../internal/describe";
import { readChromeResult, type ChromeTab } from "../internal/chrome";

/** The pictures a call returned (a screenshot), each opening the shared viewer. */
function Screenshots({ images }: { images: TranscriptImage[] }) {
  return (
    <Cluster gap="sm" align="start">
      {images.map((image) => (
        <AssetThumbnail
          key={image.key}
          asset={transcriptImage(image.key)}
          image={{
            name: `screenshot.${image.mime.slice(image.mime.indexOf("/") + 1)}`,
            sourceLabel: "Screenshot",
            alt: "Browser screenshot",
            width: image.width,
            height: image.height,
          }}
        />
      ))}
    </Cluster>
  );
}

function Tabs({ tabs }: { tabs: ChromeTab[] }) {
  return (
    <ToolSection label="Tabs">
      <Stack gap="xs">
        {tabs.map((tab) => (
          <Stack key={tab.id} gap="none">
            <Line>
              <Text variant="caption">{tab.title}</Text>
            </Line>
            <Line>
              <Text variant="caption" tone="muted" className="font-mono">
                {tab.url}
              </Text>
            </Line>
          </Stack>
        ))}
      </Stack>
    </ToolSection>
  );
}

/**
 * Every browser call — equin's agent browser (browser_*) and Claude in Chrome
 * alike: the salient input as the header (with what the agent said the act
 * is for, and an Open link for a web address), the call's code (or its action
 * list) and the result text folded beneath, and the picture a screenshot
 * returned under it, always shown. A Chrome answer is cut from its trailing
 * tab context; a tab listing shows its tabs. Equin's own screenshot result is
 * text: the browser-recording footer draws its frame under this card.
 */
export function BrowserToolView({
  event,
  input,
}: ToolViewProps<BrowserCallInput>) {
  const view = describeBrowserCall(event.name, input);
  const { family, tool } = browserToolOf(event.name);
  const result = event.result;
  const failed = result?.isError === true;
  const chrome =
    family === "chrome" && result ? readChromeResult(result.content) : null;
  const listsTabs = chrome !== null && tool.startsWith("tabs_");
  const images = result?.images;

  return (
    <ToolCallCard
      event={event}
      summary={
        <>
          <span className="font-mono">{view.summary}</span>
          {view.purpose && (
            <span className="text-muted-foreground"> — {view.purpose}</span>
          )}
        </>
      }
      note={
        listsTabs
          ? `· ${chrome.tabs.length} ${chrome.tabs.length === 1 ? "tab" : "tabs"}`
          : undefined
      }
      aside={
        view.url ? (
          <a
            href={view.url}
            target="_blank"
            rel="noreferrer"
            title={view.url}
            className="text-caption text-muted-foreground hover:text-primary-text hover:underline"
          >
            Open
          </a>
        ) : undefined
      }
      defaultOpen={failed}
      footer={images && images.length > 0 && <Screenshots images={images} />}
    >
      {view.body && (
        <ToolSection label="Input" copyText={view.body.code}>
          <HighlightedCode code={view.body.code} lang={view.body.lang} />
        </ToolSection>
      )}
      {listsTabs && chrome.tabs.length > 0 && <Tabs tabs={chrome.tabs} />}
      {result &&
        (chrome
          ? !listsTabs &&
            chrome.text !== "" && (
              <ToolOutput event={event} text={chrome.text} />
            )
          : result.content !== "" && <ToolOutput event={event} />)}
    </ToolCallCard>
  );
}
