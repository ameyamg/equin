import {
  ControlSizeProvider,
  cn,
  controlsGapClassFor,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  Stack,
  insetClass,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Rigid } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  TextEditor,
  type TextEditorOptions,
  type TextEditorText,
} from "@plugins/primitives/plugins/text-editor/web";
import { AttachFilesButton } from "@plugins/primitives/plugins/text-editor/plugins/paste-images/web";
import { DictationButton } from "@plugins/primitives/plugins/prompt-editor/plugins/voice-input/web";

/**
 * Every `TextEditor` prop except `bottomSlot`: the composer IS the bottom slot,
 * so there is no spelling for a caller to hand in a second one and silently
 * lose the bar.
 */
export type ComposerFieldProps = TextEditorText &
  Omit<TextEditorOptions, "bottomSlot"> & {
    /**
     * Leading half of the bar, after the composer's own "+" (attach files): icon
     * actions, a {@link ComposerRule}, then pills.
     *
     * Required: a composer exists to hold controls that configure what
     * submitting does. A field with nothing to put here is a plain
     * `TextEditor` — it already takes a paste, a drop and chips.
     */
    barStart: React.ReactNode;
    /** Trailing half of the bar, pushed flush right. */
    barEnd?: React.ReactNode;
    /**
     * The field's one action (send, create, launch), drawn last — after the
     * mic, so the mic sits between the trailing pills and it.
     */
    submit?: React.ReactNode;
  };

/**
 * The launch field the Improve and Launch popovers are built from: ONE box
 * holding the prose and the bar of controls that configure
 * what submitting it will do.
 *
 * It is a thin wrapper because `TextEditor` already has the seam it needs —
 * `bottomSlot` renders inside `EditorShell`'s border. So the single border, the
 * focus ring, the placeholder, the markdown⇄Lexical sync, ⌘⏎ submit, the
 * imperative `insertRef` insert and the inline chips all keep working exactly as
 * they do in a bare editor; the composer only decides what sits under the prose.
 *
 * The bar always leads with the "+" picker, so a composer attaches files as
 * well as images. Its trailing half always ends with the mic
 * (prompt-editor/voice-input), so every composer takes a spoken prompt too
 * (then `submit`, the field's one action).
 * A paste or a drop is not the composer's: every `TextEditor` takes those.
 * For a plain answer or note field (no controls to configure it), use
 * `TextEditor` itself — never a composer with an empty bar.
 *
 * Every other `TextEditor` prop is forwarded untouched.
 */
/** The bar's one density: every control on it is drawn at this rung. */
const BAR_SIZE = "sm";

export function ComposerField({
  barStart,
  barEnd,
  submit,
  ...editor
}: ComposerFieldProps) {
  return (
    <TextEditor
      {...editor}
      bottomSlot={
        // One density for everything under the prose, declared once here rather
        // than per control, so a button, a chip and a pill on this bar are the
        // same height under any theme.
        <ControlSizeProvider size={BAR_SIZE}>
          {/* The bar owns its icons' tone the way it owns their density:
                every glyph on it — a pill's, an icon button's — sits dimmed
                beside the labels, so one control cannot read brighter than
                its neighbours because it happens to be a different widget. */}
          {/* A wrapping row: on a narrow screen (a phone's sheet) the
                trailing group drops to its own line, still flush right,
                rather than running off the edge with the submit button. Where
                everything fits it is one line, as before. */}
          <Stack
            direction="row"
            wrap
            gap="xs"
            align="center"
            justify="end"
            // On touch the gap keeps neighbouring 44px hit areas apart.
            className={cn(
              controlsGapClassFor(BAR_SIZE),
              "[&_svg]:opacity-70",
              insetClass({ x: "xs", y: "xs" }),
            )}
          >
            <AttachFilesButton
              disabled={editor.disabled}
              onError={editor.onError}
            />
            {barStart}
            {/* The empty flexible cell: everything after it sits flush
                    right, in its own track rather than floating over the
                    leading half. */}
            <Fill />
            <Line className={controlsGapClassFor(BAR_SIZE)}>
              {barEnd}
              {/* The mic: dictate the prompt instead of typing it. Right of
                    the trailing pills, left of the field's one action. */}
              {!editor.disabled && <DictationButton />}
              {submit}
            </Line>
          </Stack>
        </ControlSizeProvider>
      }
    />
  );
}

/**
 * The hairline that separates the bar's icon actions from its pills. Rigid, so
 * a crowded bar never crushes it down to nothing.
 */
export function ComposerRule() {
  return <Rigid aria-hidden className="h-4 w-px bg-border" />;
}
