import { useLayoutEffect, useMemo, useRef } from "react";
import { wordKeys } from "./heard-words";
import {
  clearReadAloud,
  paintReadAloud,
  READ_ALOUD_ATTR,
} from "./paint-read-aloud";
import type { ReadAloudMark } from "./read-aloud";
import "./read-aloud.css";

/**
 * What the element holding a reply's prose spreads, so a mark being read is
 * painted over it: the ref and the attribute its `::highlight()` rule is
 * scoped to. Repainted on every commit of `text` (a streaming reply grows)
 * and every move of the mark.
 */
export function useReadAloudPaint(
  mark: ReadAloudMark | null,
  text: string,
): { ref: React.RefObject<HTMLElement | null>; [READ_ALOUD_ATTR]: "" } {
  const ref = useRef<HTMLElement>(null);
  const key = useMemo(() => Symbol("read-aloud"), []);
  const reading =
    mark?.state === "reading" || mark?.state === "cut"
      ? mark.heard
      : mark?.state === "unheard"
        ? ""
        : null;
  useLayoutEffect(() => {
    const el = ref.current;
    if (reading === null || !el) {
      clearReadAloud(key);
      return;
    }
    paintReadAloud(key, el, wordKeys(reading));
  }, [key, reading, text]);
  useLayoutEffect(() => () => clearReadAloud(key), [key]);
  return { ref, [READ_ALOUD_ATTR]: "" };
}
