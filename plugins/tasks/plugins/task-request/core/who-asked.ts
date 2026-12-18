import type { TaskAuthorKind } from "@plugins/tasks/plugins/tasks-core/core";

/**
 * Who asked for a task, derived from what the tooling recorded — never from
 * the task's text:
 *
 * - `user-filed`: a person filed it (author `human`);
 * - `user-asked`: an agent filed it and cited a user request the server found
 *   (a `tasks_ext_user_request` row);
 * - `agent`: an agent filed it with no user request recorded — whatever its
 *   text says;
 * - `system`: code filed it on its own.
 */
export type WhoAsked = "user-filed" | "user-asked" | "agent" | "system";

export function whoAsked(
  authorKind: TaskAuthorKind,
  hasUserRequest: boolean,
): WhoAsked {
  switch (authorKind) {
    case "human":
      return "user-filed";
    case "system":
      return "system";
    case "agent":
      return hasUserRequest ? "user-asked" : "agent";
  }
}

/** The word a tree line says for it (`task_tree`, the digest); none for a
 *  system task, whose title already names what filed it. */
export const WHO_ASKED_WORDS: Readonly<Record<WhoAsked, string | null>> = {
  "user-filed": "user filed",
  "user-asked": "user asked",
  agent: "agent-filed",
  system: null,
};
