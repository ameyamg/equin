import { useLive } from "@plugins/network/plugins/live/web";
import { siteMirrorStatus } from "../../core";

/**
 * Where this computer's copy of a deployment's mirrored set stands, read from
 * `site-mirror.status`: a reader reads the copy only once a whole copy is in
 * place (`copied` — older data stays readable through a failed sync). Before
 * that there is nothing to read, and `MirrorFreshness` says why (copying, not
 * synced yet, a failed pull).
 *
 * `syncing` is whether a copy is COMING: only while a pull is asked for. A
 * first copy whose pull failed stays `copying` with nothing coming (on an agent
 * worktree the pull always fails: it is handed no link key), so a reader that
 * drew "not copied" as loading drew a loader that never ends — the analytics
 * dashboard kept its skeleton cards `aria-busy` for good.
 */
export type MirrorCopy =
  | { kind: "loading" }
  | { kind: "error"; error: Error; refetch: () => Promise<void> }
  | { kind: "copied" }
  | { kind: "not-copied"; syncing: boolean };

export function useMirrorCopy(
  deploymentId: string | null,
  setId: string,
): MirrorCopy {
  const status = useLive(
    siteMirrorStatus,
    deploymentId === null ? null : { deploymentId },
  );
  switch (status.status) {
    case "loading":
      return { kind: "loading" };
    case "error":
      return { kind: "error", error: status.error, refetch: status.refetch };
    case "ready": {
      const row = status.data.find((r) => r.setId === setId);
      if (row?.copied) return { kind: "copied" };
      return { kind: "not-copied", syncing: row?.pending === true };
    }
  }
}
