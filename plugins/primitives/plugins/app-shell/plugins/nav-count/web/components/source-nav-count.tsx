import type { ReactNode } from "react";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import type { Hook } from "@plugins/framework/plugins/hook-value/core";
import type { Counts } from "../../core";
import { LiveNavCount } from "./nav-count";

/**
 * A count source: a hook reading what a row counts, as a read (loading,
 * failed or ready). For a row declared as data (a sidebar nav entry), which
 * has no component of the app's to read it in; the shell calls it inside the
 * row it draws.
 */
export type CountSource = Hook<() => ResourceResult<Counts>>;

/**
 * Calls a row's count source and draws its read. Alone in its file: calling
 * a hook carried as a value leaves this leaf uncompiled by the React
 * Compiler, and it holds nothing but the call.
 */
export function SourceNavCount({
  useCount,
}: {
  useCount: CountSource;
}): ReactNode {
  return <LiveNavCount read={useCount()} />;
}
