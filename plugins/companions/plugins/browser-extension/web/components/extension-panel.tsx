import { OwnScrollersBelow } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { useCallback } from "react";
import { CompanionPanel } from "@plugins/companions/plugins/panel/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { BrowserExtension } from "../slots";
import { useExtensionHost, type ExtensionHost } from "../host";
import {
  PopupTraceLog,
  RecordOpen,
  ShellServedCheck,
} from "../internal/shell-update";
import { NeedsExtension } from "./needs-extension";

/**
 * The extension's panel: the page its popup frames
 * (`/home/browser-extension?embed=1`), the WHOLE browser-extension app — the
 * companions' panel over `BrowserExtension.Section`, plus what only the
 * extension does: the popup following the content's height, recording each
 * open, and logging a served shell other than the popup's. Opened in a plain tab, it says it runs inside
 * the extension.
 */
function BrowserExtensionPanelBody() {
  const host = useExtensionHost();
  if (host.kind === "pending")
    return <Loading variant="block" className="size-full" />;
  if (host.kind === "absent") return <NeedsExtension />;
  return <PresentPanel host={host} />;
}

function PresentPanel({
  host,
}: {
  host: Extract<ExtensionHost, { kind: "present" }>;
}) {
  const { setHeight } = host;
  const onContentHeight = useCallback(
    (px: number) => void setHeight(px),
    [setHeight],
  );
  return (
    <CompanionPanel
      sections={BrowserExtension.Section}
      onContentHeight={onContentHeight}
    >
      <ShellServedCheck shellDigest={host.info.shellDigest} />
      <RecordOpen shellDigest={host.info.shellDigest} />
      {host.lastPopupTrace !== null && (
        <PopupTraceLog lastPopupTrace={host.lastPopupTrace} />
      )}
    </CompanionPanel>
  );
}

/** BrowserExtensionPanel, every scroller in it owned by the scroll owner (stage 2d; goes
 * when the default flips, task-1797538775-gp8lt5). */
export function BrowserExtensionPanel() {
  return (
    <OwnScrollersBelow>
      <BrowserExtensionPanelBody />
    </OwnScrollersBelow>
  );
}
