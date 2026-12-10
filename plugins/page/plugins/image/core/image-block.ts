import { z } from "zod";
import { defineBlock } from "@plugins/page/plugins/editor/core";
import { isAttachmentUrl } from "@plugins/primitives/plugins/text-editor/plugins/paste-images/core";
import { symbol } from "@plugins/ui/plugins/icons/core";

const imageIcon = symbol("image");

/** A whole line that is one markdown image: `![alt](url)`. */
const MARKDOWN_IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;

export const imageBlock = defineBlock({
  type: "image",
  schema: z.object({
    attachmentId: z.string().optional(),
    width: z.number().int().positive().optional(),
    alt: z.string().optional(),
  }),
  label: "Image",
  icon: imageIcon,
  aliases: ["picture", "photo", "img", "media"],
  empty: () => ({}), // no attachmentId → placeholder UI
  markdown: {
    // Written as the derived `<image attachmentId="…"/>` tag. Also READ from
    // the markdown spelling of an attachment image, `![alt](/api/attachments/<id>)`
    // — what an agent (or a paste from a prompt) naturally writes; without
    // this it parsed as a paragraph showing the raw link. Any other url is
    // left to prose: the block only holds attachments.
    parseLine: {
      claims: ["![](/api/attachments/abc)", "![a cat](/api/attachments/abc)"],
      parse: (line) => {
        const m = MARKDOWN_IMAGE_LINE_RE.exec(line);
        if (!m) return null;
        const attachmentId = isAttachmentUrl(m[2]!);
        if (!attachmentId) return null;
        const alt = m[1]!;
        return alt === "" ? { attachmentId } : { attachmentId, alt };
      },
    },
  },
});
