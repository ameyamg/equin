import { createContext, useContext, type ReactNode } from "react";
import type { DataViewLiveRead } from "../../core";

const LiveReadContext = createContext<DataViewLiveRead | null>(null);

/** Puts the active view's live read (`DataViewLiveRead`) under a DataView's band and body. */
export function LiveReadProvider({
  read,
  children,
}: {
  read: DataViewLiveRead;
  children: ReactNode;
}): ReactNode {
  return <LiveReadContext value={read}>{children}</LiveReadContext>;
}

/**
 * What the view reads, as the server reads it (`DataViewLiveRead`), anywhere
 * inside a DataView — its title, rows, item actions, group headers — so an
 * action can ask the server for exactly the rows the view stands for, in its
 * order (Jukebox's Play), never just the loaded ones. Throws outside a
 * DataView.
 */
export function useDataViewLiveRead(): DataViewLiveRead {
  const read = useContext(LiveReadContext);
  if (read === null) {
    throw new Error(
      "useDataViewLiveRead must be used inside a DataView (its title, body, rows, item actions or group headers)",
    );
  }
  return read;
}
