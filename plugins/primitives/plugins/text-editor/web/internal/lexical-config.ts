import type { InitialConfigType } from "@lexical/react/LexicalComposer";
import type { NodeExtension } from "./node-extensions";
import { ProvisionalTextNode } from "./provisional-text-node";

export const TEXT_EDITOR_THEME = {
  text: { base: "" },
} as const;

export function buildInitialConfig(opts: {
  namespace: string;
  onError: (err: Error) => void;
  extensions: readonly NodeExtension[];
}): InitialConfigType {
  return {
    namespace: opts.namespace,
    theme: TEXT_EDITOR_THEME,
    nodes: [
      // One class once: several families can feed one node (inline-chip's
      // one-line and line-spanning chips).
      ...new Set(opts.extensions.map((ext) => ext.node.Node)),
      // Every editor can show text not settled yet (`useProvisionalText`).
      ProvisionalTextNode,
    ],
    onError: opts.onError,
  };
}
