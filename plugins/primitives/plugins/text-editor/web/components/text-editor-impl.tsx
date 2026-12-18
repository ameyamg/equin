import { ComposerBox } from "./composer-box";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { localUndoProps } from "@plugins/primitives/plugins/undo-redo/web";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { PlainTextPlugin } from "@lexical/react/LexicalPlainTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { AutoFocusPlugin } from "@lexical/react/LexicalAutoFocusPlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { DROP_COMMAND } from "lexical";
import { unownedScroller } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { buildInitialConfig } from "../internal/lexical-config";
import { EnterKeyPlugin } from "../internal/enter-key-plugin";
import { DecoratorNavPlugin } from "@plugins/primitives/plugins/text-editor/plugins/decorator-nav/web";
import { DecoratorBlockPlugin } from "../internal/decorator-block-plugin";
import {
  TokenBoundaryPlugin,
  TokenPastePlugin,
} from "@plugins/primitives/plugins/text-editor/plugins/token-extension/plugins/node/web";
import { ImageGallery } from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { TextEditorSlots } from "../slots";
import {
  getNodeExtensions,
  type NodeExtension,
} from "../internal/node-extensions";
import {
  applyMarkdownToEditor,
  serializeEditorToMarkdown,
  $selectMarkdownRange,
} from "../internal/markdown";
import { useInsertMarkdown } from "../internal/use-insert-markdown";
import { useReplaceMarkdown } from "../internal/use-replace-markdown";
import { ProvisionalTextPlugin } from "../internal/provisional-text";
import {
  resolveTextKeep,
  type KeptBinding,
  type KeptPart,
  type KeptText,
  type Transient,
} from "@plugins/primitives/plugins/kept-state/core";
import type { PromptMarkdown } from "../../core";
import { editorMarkdown } from "../internal/prompt-mint";

/**
 * The editor's required `keep` (kept-state's `TextKeep`): whether what is
 * typed survives a reload and a tab switch.
 * - kept (a `useKept` / `useDraft` binding, or a field that keeps its own
 *   text): the binding is the value; an `onChange` still runs, after it.
 * - `transient("<why>")`: the editor takes its caller's `value` / `onChange`.
 *
 * What it hands out is `PromptMarkdown` — the editor is that brand's producer,
 * so an endpoint taking a person's text for an agent compiles only with it.
 * A kept binding of `PromptMarkdown` (a draft store whose schema is
 * `PromptMarkdownSchema`) keeps the brand on the stored value too.
 */
export type TextEditorText =
  | {
      keep:
        | KeptBinding<string>
        | KeptText
        | KeptBinding<PromptMarkdown>
        | KeptPart<PromptMarkdown>;
      value?: never;
      onChange?: (markdown: PromptMarkdown) => void;
    }
  | {
      keep: Transient;
      value: string;
      onChange: (markdown: PromptMarkdown) => void;
    };

export type TextEditorProps = TextEditorText & TextEditorOptions;

export interface TextEditorOptions {
  onSubmit?: () => void;
  /** Which Enter submits (`EnterKeyPlugin`): `"bare-enter"` submits on a
   *  bare Enter and leaves ⌘/Ctrl+Enter to the page. */
  submitMode?: "enter" | "bare-enter" | "cmd-enter" | "none";
  placeholder?: string;
  /** The textbox's accessible name, where no visible label names it. */
  ariaLabel?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  minRows?: number;
  maxHeight?: string;
  namespace?: string;
  onError?: (msg: string) => void;
  insertRef?: React.MutableRefObject<((text: string) => void) | null>;
  /** Receives the editor's replace-the-whole-draft handle (`useReplaceMarkdown`:
   *  caret at the end, focused) once it is mounted. */
  replaceRef?: React.MutableRefObject<((text: string) => void) | null>;
  // Character range [start, end] in the raw `value` to select on mount.
  // Used to open the editor with a span pre-selected (e.g. drag-select-to-edit).
  initialSelection?: { start: number; end: number } | null;
  bottomSlot?: React.ReactNode;
}

const noChange = (): void => {};

export function TextEditor({
  keep,
  value: callerValue,
  onChange: callerChange,
  onSubmit,
  submitMode = "cmd-enter",
  placeholder,
  ariaLabel,
  disabled,
  autoFocus,
  className,
  minRows = 3,
  maxHeight,
  namespace = "text-editor",
  onError,
  insertRef,
  replaceRef,
  initialSelection,
  bottomSlot,
}: TextEditorProps) {
  const kept = resolveTextKeep<PromptMarkdown>(keep);
  const value = kept === null ? (callerValue ?? "") : kept.value;
  const onChange =
    kept === null
      ? (callerChange ?? noChange)
      : (markdown: PromptMarkdown) => {
          kept.set(markdown);
          callerChange?.(markdown);
        };
  // Read at render, never memoized: the registry folds in lazy sources whose
  // families register as the plugin tiers load (see `getNodeExtensions`).
  const extensions = getNodeExtensions();
  // The Lexical composer must know every node class up-front and must not be
  // rebuilt (that remounts the editor). The node-class set is fixed at boot, so
  // key the config on the node types — `extensions` identity churns each render.
  const nodeKey = extensions.map((ext) => ext.node.type).join("|");
  const initialConfig = useMemo(
    () =>
      buildInitialConfig({
        namespace,
        onError: (err) =>
          onError?.(err instanceof Error ? err.message : String(err)),
        extensions,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nodeKey captures the boot-stable node-class set; `extensions` identity churns each render
    [namespace, onError, nodeKey],
  );

  return (
    <LexicalComposer initialConfig={initialConfig}>
      {/* One gallery per editor: every image token drawn in it (Lexical
          portals decorators inside this tree) joins it, so the viewer opened
          from one pasted image steps through all of them with ← / →. Without
          it each thumbnail is a gallery of one. */}
      <ImageGallery>
        <EditorShell
          placeholder={placeholder}
          ariaLabel={ariaLabel}
          disabled={!!disabled}
          autoFocus={!!autoFocus}
          className={className}
          minRows={minRows}
          maxHeight={maxHeight}
          bottomSlot={bottomSlot}
        />
        <ValueSyncPlugin
          value={value}
          onChange={onChange}
          extensions={extensions}
        />
        {initialSelection && (
          <InitialSelectionPlugin
            selection={initialSelection}
            extensions={extensions}
          />
        )}
        <PluginSlot onError={onError} extensions={extensions} />
        <DecoratorNavPlugin />
        <DecoratorBlockPlugin />
        <TokenPastePlugin extensions={extensions} />
        <TokenBoundaryPlugin extensions={extensions} />
        <EnterKeyPlugin onSubmit={onSubmit ?? null} submitMode={submitMode} />
        {insertRef && <InsertPlugin insertRef={insertRef} />}
        {replaceRef && <ReplacePlugin replaceRef={replaceRef} />}
        <ProvisionalTextPlugin />
        <HistoryPlugin />
        <RootUnownedPlugin />
      </ImageGallery>
    </LexicalComposer>
  );
}

// Imperative insert-at-caret handle: publishes the editor's own insert (see
// `useInsertMarkdown`) to a caller outside the composer.
function InsertPlugin({
  insertRef,
}: {
  insertRef: React.MutableRefObject<((text: string) => void) | null>;
}) {
  const insert = useInsertMarkdown();
  useEffect(() => {
    insertRef.current = insert;
    return () => {
      insertRef.current = null;
    };
  }, [insert, insertRef]);
  return null;
}

// Imperative replace handle: publishes the editor's own replace (see
// `useReplaceMarkdown`) to a caller outside the composer.
function ReplacePlugin({
  replaceRef,
}: {
  replaceRef: React.MutableRefObject<((text: string) => void) | null>;
}) {
  const replace = useReplaceMarkdown();
  useEffect(() => {
    replaceRef.current = replace;
    return () => {
      replaceRef.current = null;
    };
  }, [replace, replaceRef]);
  return null;
}

// Selects a raw-string character range once on mount. Rendered after
// ValueSyncPlugin so its mount effect runs after the value has been applied to
// the editor (React fires sibling effects in render order), guaranteeing the
// target nodes exist before we place the selection.
function InitialSelectionPlugin({
  selection,
  extensions,
}: {
  selection: { start: number; end: number };
  extensions: readonly NodeExtension[];
}) {
  const [editor] = useLexicalComposerContext();
  const extensionsRef = useLatestRef(extensions);
  const selectionRef = useLatestRef(selection);
  useEffect(() => {
    editor.focus();
    editor.update(() => {
      const { start, end } = selectionRef.current;
      $selectMarkdownRange(start, end, extensionsRef.current);
    });
    // Mount-only: apply the captured selection once. `editor` is stable and the
    // refs are stable useLatestRef handles, so the effect never re-runs.
  }, [editor]);
  return null;
}

function EditorShell({
  placeholder,
  ariaLabel,
  disabled,
  autoFocus,
  className,
  minRows,
  maxHeight,
  bottomSlot,
}: {
  placeholder?: string;
  ariaLabel: string | undefined;
  disabled: boolean;
  autoFocus: boolean;
  className?: string;
  minRows: number;
  maxHeight?: string;
  bottomSlot?: React.ReactNode;
}) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  // Frozen at mount: `autoFocus` means "take focus when the editor appears",
  // not "take it whenever this prop turns true".
  const [focusOnMount] = useState(autoFocus && !disabled);

  // `minRows` counts lines of the editor's own text (`lh`), with its padding
  // outside them (`box-content` on the editable): a fixed rem per row left
  // dead space under a one-line field whose line is shorter than the rem.
  const minHeight = `${Math.max(minRows, 1)}lh`;

  // The whole box is the drop target, not just the editable: a file dropped on
  // the padding or the bottom bar is dispatched as a drop into the editor, so
  // whichever editor plugin claims dropped files handles it. A drop on the
  // editable itself is Lexical's own to dispatch.
  const [fileDragOver, setFileDragOver] = useState(false);

  return (
    <ComposerBox
      onDragOver={(e) => {
        if (disabled || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setFileDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFileDragOver(false);
      }}
      onDrop={(e) => {
        setFileDragOver(false);
        if (disabled || e.defaultPrevented) return;
        // Lexical dispatched this one itself: never a second time.
        if (editor.getRootElement()?.contains(e.target as Node)) return;
        if (!e.dataTransfer.types.includes("Files")) return;
        if (editor.dispatchCommand(DROP_COMMAND, e.nativeEvent)) {
          e.preventDefault();
        }
      }}
      // The box is a card: the shape group's card corners, the density
      // group's `padComposer` (none by default) and the palette's `composer`
      // fill (transparent, or `input` at 30% in dark mode, by default).
      edge={fileDragOver ? "drop" : "rest"}
      disabled={disabled}
    >
      {/* One grid cell holds both the editable and its placeholder, so the box
          is as tall as whichever is taller: a placeholder that wraps past
          `minRows` grows the editor instead of spilling over `bottomSlot`. */}
      <div
        // eslint-disable-next-line layout/no-adhoc-layout -- stacks Lexical's two sibling children (ContentEditable + placeholder, a third-party Fragment) in one in-flow cell; no primitive stacks siblings in flow
        className={cn(
          // Every direct child into cell 1/1: Lexical wraps the placeholder in
          // its own `<div aria-hidden>`, so the placement cannot sit on our node
          // — and that wrapper, painted above the editable, must pass clicks.
          "grid *:col-start-1 *:row-start-1 [&>[aria-hidden]]:pointer-events-none",
          disabled && "opacity-50 pointer-events-none cursor-not-allowed",
        )}
      >
        <PlainTextPlugin
          contentEditable={
            <ContentEditable
              // This editor mounts its own `HistoryPlugin` (below), so ⌘Z here
              // is an edit to THIS editor and nothing else — claimed back from
              // any surface-undo region it happens to be rendered inside.
              {...localUndoProps}
              style={{ minHeight, maxHeight }}
              // eslint-disable-next-line layout/no-adhoc-layout -- overflow-y-auto configures the scroll on Lexical's third-party ContentEditable element (its own clamped editor viewport), not a primitive boundary
              className={cn(
                "box-content min-w-0 p-composer-text text-body outline-none resize-none",
                "overflow-y-auto",
                className,
              )}
              // A textbox whether or not it can be edited now: Lexical (0.53)
              // gives a read-only editor with no accessible name no role and
              // then strips its aria-placeholder — so a disabled composer lost
              // the sentence saying why it is disabled ("… isn't available in
              // this version of the app").
              role="textbox"
              aria-label={ariaLabel}
              aria-disabled={disabled}
              aria-placeholder={placeholder ?? ""}
              placeholder={
                // Shares the editable's grid cell (see the wrapper above) and so
                // counts toward the box's height, unlike an absolute overlay.
                <div className="text-faint-foreground pointer-events-none select-none p-composer-text text-body">
                  {placeholder ?? ""}
                </div>
              }
            />
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        {/* Lexical's own plugin, not a bare `editor.focus()`: that only moves
            the selection, and in a just-mounted editor whose root is still
            empty there is none to move, so DOM focus is never taken. This is
            what a lazily loaded editor landing inside an already-open popover
            hits — the popover has focused its first control by then. The
            plugin's callback focuses the root when selection did not. */}
        {focusOnMount && <AutoFocusPlugin />}
      </div>
      {bottomSlot}
    </ComposerBox>
  );
}

function PluginSlot({
  onError,
  extensions,
}: {
  onError?: (msg: string) => void;
  extensions: readonly NodeExtension[];
}) {
  return (
    <TextEditorSlots.Plugin.Render>
      {(item) => <item.component onError={onError} extensions={extensions} />}
    </TextEditorSlots.Plugin.Render>
  );
}

function ValueSyncPlugin({
  value,
  onChange,
  extensions,
}: {
  value: string;
  onChange: (markdown: PromptMarkdown) => void;
  extensions: readonly NodeExtension[];
}) {
  const [editor] = useLexicalComposerContext();
  const selfWriteRef = useRef(false);
  const lastSerializedRef = useRef<string | null>(null);
  const onChangeRef = useLatestRef(onChange);
  // Read fresh inside effects so the (boot-stable) extension set is never a
  // dependency that would re-run the markdown sync.
  const extensionsRef = useLatestRef(extensions);

  useEffect(() => {
    if (lastSerializedRef.current === value) return;
    // The write commits synchronously (discrete), so the window covers only
    // its own update: an insert made in the same commit (a host applying a
    // pending insert as the editor mounts) is the user's change and reaches
    // onChange.
    selfWriteRef.current = true;
    try {
      applyMarkdownToEditor(editor, value, extensionsRef.current);
    } finally {
      selfWriteRef.current = false;
    }
    lastSerializedRef.current = value;
  }, [editor, value]);

  useEffect(() => {
    return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (selfWriteRef.current) return;
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      const md = serializeEditorToMarkdown(editor, extensionsRef.current);
      if (md === lastSerializedRef.current) return;
      lastSerializedRef.current = md;
      onChangeRef.current(editorMarkdown(md));
    });
  }, [editor]);

  return null;
}

/**
 * The editable root scrolls itself (its `maxHeight`), and is declared NOT
 * owned by the scroll owner: Lexical removes every node in its root it did
 * not make, the owner's room marker (the scroller's first child) included.
 * Its one scroll write, the caret reveal while typing, is the reader's own.
 */
function RootUnownedPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    let undo: (() => void) | null = null;
    const off = editor.registerRootListener((root) => {
      undo?.();
      undo =
        root === null
          ? null
          : unownedScroller(root, { why: "library-owns-children" });
    });
    return () => {
      off();
      undo?.();
    };
  }, [editor]);
  return null;
}
