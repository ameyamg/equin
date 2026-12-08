import {
  ATTACHMENT_MARKDOWN_RE,
  isAttachmentUrl,
  isImageRef,
} from "@plugins/primitives/plugins/text-editor/plugins/paste-images/core";

/**
 * A prompt's text as a name a person reads: its first line that has words,
 * with every attachment reference read as its chip reads — an image dropped
 * (`![](/api/attachments/…)` is a URL, never a name), a file as its file
 * name — and runs of spaces folded. A line holding only images is named
 * "Image", only nameless files "File"; text with nothing at all gives "".
 * Every title made from a prompt (a task's fallback title, a conversation's
 * name) goes through here, so none can store the prompt's markdown.
 */
export function readableTitle(text: string): string {
  let image = false;
  let file = false;
  const words = text.replace(
    ATTACHMENT_MARKDOWN_RE,
    (whole: string, name: string, url: string) => {
      if (isAttachmentUrl(url) === null) return whole;
      if (isImageRef(whole)) {
        image = true;
        return " ";
      }
      file = true;
      return ` ${name} `;
    },
  );
  for (const line of words.split(/\r?\n/)) {
    const readable = line.replace(/\s+/g, " ").trim();
    if (readable) return readable;
  }
  if (image) return "Image";
  if (file) return "File";
  return "";
}

/**
 * What to call a conversation where it is named once and kept — a
 * notification's subject, sent as a snapshot: its own title, else its task's
 * (a conversation takes its task's title at creation, so an untitled one is
 * rare), else "Untitled" — each read through {@link readableTitle}, so a title
 * stored before titles were made readable still names it in words. The same
 * words the conversation list's `conversation` title mode shows, minus its
 * "Starting…", which is a claim about the status at render time, not a name
 * to store.
 */
export function conversationName(conv: {
  title: string | null;
  taskTitle: string;
}): string {
  return (
    readableTitle(conv.title ?? "") ||
    readableTitle(conv.taskTitle) ||
    "Untitled"
  );
}
