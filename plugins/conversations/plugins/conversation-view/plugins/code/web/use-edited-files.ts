import { useMemo } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { conversationWorkspaces } from "@plugins/tasks/plugins/tasks-core/core";
import {
  combineResources,
  mapResource,
  type ResourceUnavailable,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  resolved,
  type Resolvable,
} from "@plugins/network/plugins/live/plugins/live-state/core";
import {
  EDITED_FILES_MAX,
  editedFile,
  editedFiles,
  type EditedFile,
  type EditedFilesSummary,
} from "../core";

/** A conversation's edited files, as a reader without a viewport holds them. */
export interface EditedFilesRead {
  /** The files, by path — the whole set, or its first `EDITED_FILES_MAX`. */
  files: EditedFile[];
  /** The WHOLE set's totals, whatever `files` holds. */
  summary: EditedFilesSummary;
  /** `files` is the whole set — false when it was cut at `EDITED_FILES_MAX`. */
  complete: boolean;
}

// The edited files, read as pages by path up to `EDITED_FILES_MAX` (bounded:
// past it `complete` is false and `summary.count` says how many there are),
// joined with the meta that says whether the worktree could be measured at all.
// The result is a `Resolvable`: consumers narrow on `.resolved` (an unresolved
// worktree renders its `reason`, not a fake empty list). A `null` id (no
// conversation in the route yet) reads nothing and stays pending. The files are
// measured from git on disk (`needsMachine`), so under a host without the
// computer the read is `unavailable` — its own arm, never an empty list.
//
// Not read while the conversation's checkout files are still being written
// (its spawn has not flipped `filesPending`): the set is not known yet, so the
// read stays pending rather than subscribing a tuple that answers "worktree
// unavailable" until the flip re-runs it. The gate reads the conversation's
// `conversationWorkspaces` row — the very tuple the server's loader follows —
// so no reader subscribes before the loader can see the files
// (research/2026-12-09-global-attempt-files-ready.md). It sits here, in the one
// hook every reader of the set goes through, so a surface cannot read early
// and leave the answer cached for the others.
export function useEditedFiles(
  conversationId: string | null,
): ResourceResult<Resolvable<EditedFilesRead>> | ResourceUnavailable {
  const ws = useLive(conversationWorkspaces, { id: conversationId });
  // A failed row read does not hold the set back: the set's own read follows
  // the same row and surfaces the failure, never a loading that lasts forever.
  const filesKnown =
    ws.status === "error" ||
    (ws.status === "ready" && (!ws.found || !ws.row.filesPending));
  const query =
    conversationId === null || !filesKnown ? null : { id: conversationId };
  const pages = useLive(editedFiles, query, { limit: EDITED_FILES_MAX });
  const meta = useLive(editedFiles.meta, query);
  return useMemo(
    () =>
      mapResource(
        combineResources({ pages, meta }),
        (data): Resolvable<EditedFilesRead> => {
          if (!data.meta.resolved) return data.meta;
          const summary = data.meta.value;
          return resolved({
            files: data.pages,
            summary,
            complete: data.pages.length >= summary.count,
          });
        },
      ),
    [pages, meta],
  );
}

// One edited file of a checkout (an attempt id) by path — `null` when the
// path is clean — wherever in the set it falls; a checkout that resolves to no
// attempt's worktree is `{ resolved: false }`. A `null` checkout reads nothing.
export function useEditedFile(
  worktree: string | null,
  path: string,
): ResourceResult<Resolvable<EditedFile | null>> | ResourceUnavailable {
  return useLive(editedFile, worktree === null ? null : { worktree, path });
}
