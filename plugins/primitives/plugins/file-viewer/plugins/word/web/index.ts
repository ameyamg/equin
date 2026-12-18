import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { FileViewer } from "@plugins/primitives/plugins/file-viewer/web";
import { WordView } from "./components/word-view";
import { supportsWord } from "./internal/supports";

export default {
  description:
    "Word document preview for .docx / .docm / .dotx files in any file system, and for a part declared as one (a mail attachment): the document laid out as pages by docx-preview (styles, numbering, tables, images, headers and footers), converted in the page into static HTML and shown in the isolated preview frame — no script, nothing fetched. The binary .doc is not read.",
  contributions: [
    FileViewer.Renderer({
      id: "word",
      label: "Document",
      supports: ({ file }) => supportsWord(file),
      component: WordView,
    }),
  ],
} satisfies PluginDefinition;
