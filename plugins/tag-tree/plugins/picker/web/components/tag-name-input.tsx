import { useEffect, useId, useRef, useState } from "react";
import { Input } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { fillClasses } from "@plugins/primitives/plugins/css/plugins/fill/web";

/** What the field says under the text as it is typed. */
export interface TagNameNote {
  /** Why the backend would refuse it: Enter keeps the field open, blur reverts. */
  error: string | null;
  /** Where it lands, when that is not where it is ("Goes in yy — creates yy"). */
  hint: string | null;
}

/**
 * A tag's name typed in place (a rename, or a new tag's draft row): focused
 * and selected on mount; Enter or blur commits the trimmed text, Escape
 * commits `initial` (a revert — for a draft, the blank that discards it). The
 * caller decides what blank or unchanged means. `note` reads the text as it
 * is typed: an error is shown in the field and never committed (Enter keeps
 * the field open, blur reverts), a hint is shown under it. The row's own
 * gestures (pick, drag, open) never see the input's clicks and keys.
 * Committed by a key, the field hands focus to `returnFocus` (it is about to
 * unmount, and focus would fall to the page); a blur leaves focus where it
 * went.
 */
export function TagNameInput({
  initial,
  placeholder,
  note,
  onCommit,
  returnFocus,
}: {
  initial: string;
  placeholder: string;
  note(text: string): TagNameNote;
  onCommit(name: string): void;
  /** Where focus goes after Enter or Escape: the row renamed, or the draft's parent. */
  returnFocus(): void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const noteId = useId();
  const [text, setText] = useState(initial);
  const { error, hint } = note(text);
  useEffect(() => {
    focusElement(ref.current, { reveal: false });
    ref.current?.select();
  }, []);
  const commit = (name: string) => {
    if (done.current) return;
    done.current = true;
    onCommit(name.trim());
  };
  const message = error ?? hint;
  return (
    <Stack direction="col" gap="none" className={fillClasses("x")}>
      <Input
        ref={ref}
        keep={transient("a name typed in place: committed on Enter or blur")}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-invalid={error !== null || undefined}
        aria-describedby={message === null ? undefined : noteId}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && note(e.currentTarget.value).error === null) {
            commit(e.currentTarget.value);
            // After the commit: the blur this causes finds it done.
            returnFocus();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            commit(initial);
            returnFocus();
          }
        }}
        onBlur={(e) =>
          commit(
            note(e.currentTarget.value).error === null
              ? e.currentTarget.value
              : initial,
          )
        }
      />
      {message === null ? null : (
        <Text
          id={noteId}
          role={error === null ? undefined : "alert"}
          variant="caption"
          tone={error === null ? "muted" : "destructive"}
        >
          {message}
        </Text>
      )}
    </Stack>
  );
}
