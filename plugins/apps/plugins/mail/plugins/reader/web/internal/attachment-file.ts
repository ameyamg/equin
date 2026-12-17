import { assetPath } from "@plugins/infra/plugins/endpoints/core";
import type { AssetFile } from "@plugins/infra/plugins/paths/plugins/file-systems/core";
import {
  attachmentType,
  isAttachedMessage,
  mailAttachment,
  type ReaderAttachment,
} from "../../core";

/** The name a file of a message is shown and saved under. */
export function attachmentName(
  a: Pick<ReaderAttachment, "filename" | "mimeType">,
): string {
  if (a.filename !== "") return a.filename;
  return isAttachedMessage(a) ? "Attached message.eml" : "Attachment";
}

/**
 * One file of a message as the file viewer reads it: the bytes the attachment
 * route serves, named by the file's own name, and a stranger's (anyone can
 * mail you anything) — so nothing in it runs.
 */
export function attachmentFile(
  threadId: string,
  messageId: string,
  a: Pick<ReaderAttachment, "partId" | "filename" | "mimeType">,
): AssetFile {
  return {
    fs: "asset",
    asset: assetPath(
      mailAttachment,
      { threadId, messageId, partId: a.partId },
      {},
    ),
    path: attachmentName(a),
    // The type the route serves it as: a nameless part (an Outlook invite) is
    // still typed, so the viewer picks its renderer by it.
    contentType: attachmentType(a),
    trust: "untrusted",
  };
}

/**
 * Image types the attachment route serves as themselves (its inline list) and
 * an `<img>` draws: these open in the image viewer.
 */
const VIEWER_IMAGE_TYPES = /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/i;

/** Whether a file of a message opens in the image viewer (by the type the route serves it as). */
export function opensInImageViewer(
  a: Pick<ReaderAttachment, "mimeType" | "filename">,
): boolean {
  return VIEWER_IMAGE_TYPES.test(attachmentType(a));
}

/** A size as a person reads it (`12 KB`, `1.4 MB`). */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
