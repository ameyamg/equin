import { useCallback, useRef, type Ref } from "react";

type Cleanup = () => void;

function attach<E>(ref: Ref<E> | undefined, el: E): Cleanup {
  if (ref == null) return () => {};
  if (typeof ref === "function") {
    const cleanup = ref(el);
    return typeof cleanup === "function" ? cleanup : () => void ref(null);
  }
  ref.current = el;
  return () => {
    ref.current = null;
  };
}

/**
 * Join a row's refs into one callback, stable while they are, that keeps
 * each one's React 19 cleanup: a focus stop's ref detaches through the
 * cleanup it returns (it ignores `null`). The joined ref returns a cleanup
 * AND runs it when called with `null`, so it detaches under React and under
 * a caller that composes it the pre-19 way (DataTable's row ref).
 */
export function useJoinedRef<E>(
  a: Ref<E> | undefined,
  b: Ref<E> | undefined,
): (el: E | null) => Cleanup | undefined {
  const held = useRef<Cleanup | null>(null);
  return useCallback(
    (el: E | null) => {
      held.current?.();
      held.current = null;
      if (el === null) return undefined;
      const undoA = attach(a, el);
      const undoB = attach(b, el);
      const undo = () => {
        if (held.current !== undo) return;
        held.current = null;
        undoA();
        undoB();
      };
      held.current = undo;
      return undo;
    },
    [a, b],
  );
}
