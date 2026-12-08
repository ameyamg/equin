import { Attachments } from "@plugins/infra/plugins/attachments/server";
import {
  generatedImageAttachmentLinksEntityRef,
  imageRequestAttachmentLinksEntityRef,
} from "../../core";
import { _imageGenImages, _imageGenRequests } from "./tables";

// A ready image's bytes are owned by its row (deleting the image drops the
// link, and the orphan sweep then reclaims the bytes unless a conversation
// still links them). A request owns the attachment-kind references it was
// given (an upload, a file the tool read), so they outlive the hour an
// unlinked upload is kept. Kept beside `./tables.ts`, in the drizzle-kit glob
// via the `schema-*.ts` pattern.
export const generatedImageAttachments = Attachments.defineLink(
  _imageGenImages,
  generatedImageAttachmentLinksEntityRef,
);
export const imageRequestAttachments = Attachments.defineLink(
  _imageGenRequests,
  imageRequestAttachmentLinksEntityRef,
);
export const _imageGenImagesAttachmentsTable = generatedImageAttachments.table;
export const _imageGenRequestsAttachmentsTable = imageRequestAttachments.table;
