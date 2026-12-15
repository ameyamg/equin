import type { ReactNode } from "react";
import { assetPath } from "@plugins/infra/plugins/endpoints/core";
import { useAssetSrc } from "@plugins/infra/plugins/endpoints/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { mailAttachment, type ReaderAttachment } from "../../core";
import {
  attachmentFile,
  attachmentName,
  formatFileSize,
  useOpensInPane,
} from "../internal/attachment-file";
import { mailAttachmentPane } from "../panes";

const attachIcon = symbol("attach-file");

/**
 * One file of a thread as a list row names it (the prototype's `.tagc`): the
 * paperclip and the file name. It opens as the reader's chip opens the same
 * file (`useOpensInPane`): a file the viewer shows (or an attached message) in
 * the attachment pane alone, beside the list — not inside its thread: the
 * chip is a way to the file, the row itself the way to the thread — and
 * anything else downloaded. It sits in a `RowIsland`: in a list row, one of
 * a row whose body holds controls (`bodyControls`), never inside the row's own
 * link; in a table cell, a plain one.
 */
export function MailFileChip({
  threadId,
  attachment: a,
}: {
  threadId: string;
  attachment: Pick<
    ReaderAttachment,
    "partId" | "filename" | "mimeType" | "size"
  > & { messageId: string };
}): ReactNode {
  const params = { threadId, messageId: a.messageId, partId: a.partId };
  const inPane = useOpensInPane(attachmentFile(threadId, a.messageId, a), a);
  const save = useAssetSrc(
    assetPath(mailAttachment, params, { download: "1" }),
  );
  const openPane = useOpenPane();
  const name = attachmentName(a);
  const title = `${name} · ${formatFileSize(a.size)}`;
  // The prototype's `.tagc`: 13px clip, 5px gap, 12px text, ≤ 170px.
  const inner = (
    <Line className="max-w-[10.625rem] gap-xsm text-muted-foreground">
      <Icon icon={attachIcon} className={cn("size-3.5", rigidClass())} />
      <Text variant="caption" className="truncate">
        {name}
      </Text>
    </Line>
  );
  const chipClass = "rounded-sm hover:text-foreground hover:underline";
  if (inPane) {
    // The file alone beside the list (⌘/middle-click: that route in a new
    // tab); its pane's own address names the thread, so nothing is lost.
    return (
      <button
        type="button"
        className={chipClass}
        title={`Open ${title}`}
        {...openPane.link(mailAttachmentPane, params, { mode: "root" })}
      >
        {inner}
      </button>
    );
  }
  if (save.kind !== "ready") {
    return (
      <span
        title={save.kind === "loading" ? name : `${name} (${save.message})`}
      >
        {inner}
      </span>
    );
  }
  // Nothing here shows it: the chip itself saves it.
  return (
    <a
      href={save.src}
      download={name}
      className={chipClass}
      title={`Download ${title}`}
    >
      {inner}
    </a>
  );
}
