import { TextEditorSlots } from "./slots";
import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { TextEditor } from "./components/text-editor";
export {
  ComposerActions,
  ComposerBox,
  ComposerLine,
  ComposerText,
  type ComposerBoxEdge,
} from "./components/composer-box";
export type {
  TextEditorOptions,
  TextEditorProps,
  TextEditorText,
} from "./components/text-editor-impl";
export { TextEditorSlots, type TextEditorPluginProps } from "./slots";
export type { NodeExtension } from "./internal/node-extensions";
export { useInsertMarkdown } from "./internal/use-insert-markdown";
export { useProvisionalText } from "./internal/provisional-text";
export { useTakeMarkdownWith } from "./internal/use-take-markdown-with";
export { useReadMarkdown } from "./internal/use-read-markdown";
export { useNodeClasses, type NodeClasses } from "./internal/use-node-classes";
export { SUBMIT_KEY_COMMAND } from "./internal/enter-key-plugin";
export { $splitParagraphAtLineBreak } from "./internal/decorator-block-plugin";

export default {
  description:
    "Generic Lexical-based rich text editor primitive — the prompt field: what it hands out (onChange, its kept value, useTakeMarkdownWith / useReadMarkdown) is PromptMarkdown (core), the only text an endpoint taking a person's words for an agent accepts. Plugins inject behaviors via the Plugin slot; its inline tokens are the families registered with token-extension/web's registerTokenFamily (one registry with every read surface).",
  contributions: [],
  slots: TextEditorSlots,
} satisfies PluginDefinition;
