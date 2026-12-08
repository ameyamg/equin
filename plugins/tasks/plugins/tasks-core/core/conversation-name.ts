import {
  ATTACHMENT_MARKDOWN_RE,
  isAttachmentUrl,
  isImageRef,
} from "@plugins/primitives/plugins/text-editor/plugins/paste-images/core";
import {
  splitUiContext,
  uiContextLabel,
} from "@plugins/primitives/plugins/ui-context/core";

/**
 * A prompt's text as a name a person reads: its first line that has words,
 * with every chip read as the chip reads — a picked element (`<ui-context>`
 * tag) as its label, never the tag's markup (set off by spaces, since the
 * field draws the chip as its own word even when typed words touch the tag; a
 * tag the parser refuses stays as typed, the way the field draws it), an image
 * dropped (`![](/api/attachments/…)` is a URL, never a name), a file as its
 * file name — and runs of spaces folded. A line holding only images is named
 * "Image", only nameless files "File"; text with nothing at all gives "".
 * Every task title is stored through here (tasks-core's createTask /
 * updateTask / updateTaskTitle), as is every conversation name, so none can
 * hold the prompt's markup.
 */
export function readableTitle(text: string): string {
  let image = false;
  let file = false;
  const labelled = splitUiContext(text)
    .map((segment) => {
      switch (segment.kind) {
        case "text":
          return segment.text;
        case "malformed":
          return segment.raw;
        case "tag":
          return ` ${uiContextLabel(segment.meta).title} `;
      }
    })
    .join("");
  const words = labelled.replace(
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
