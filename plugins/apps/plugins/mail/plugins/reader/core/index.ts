export {
  inlineImageToken,
  MAIL_INLINE_IMAGES_MAX,
  MAIL_THREAD_REFUSALS,
  mailInlineImages,
  mailMessage,
  mailThread,
  READER_MESSAGES_MAX,
  ReaderAttachmentSchema,
  ReaderInlineImageSchema,
  ReaderMessageSchema,
  ReaderReactionSchema,
  ReaderThreadSchema,
  type MailThreadRefusal,
  type ReaderAttachment,
  type ReaderInlineImage,
  type ReaderMessage,
  type ReaderReaction,
  type ReaderThread,
} from "./internal/thread";
export {
  mailAttachment,
  mailImageProxy,
  mailInlinePart,
} from "./internal/endpoints";
export { attachmentType } from "./internal/attachment-type";
export {
  assertThreadMessageId,
  attachedMessageId,
  attachedMessageParent,
  isAttachedMessage,
} from "./internal/attached";
