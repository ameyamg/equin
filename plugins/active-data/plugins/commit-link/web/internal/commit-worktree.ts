import { useContentCheckout } from "@plugins/primitives/plugins/file-links/web";

/** Content outside every host that names a checkout reads equin's repository. */
const DEFAULT_WORKTREE = "main";

/**
 * The worktree a commit-link lookup and the pane it opens name: the checkout
 * the hosting content is about (`FileLinksWorkspaceProvider` — a conversation
 * declares its attempt), or `"main"` outside every host; `null` while the host
 * does not know its checkout yet. One hook because it is one decision: the
 * claim resolves the sha there, and the pane it opens must read the same
 * repository.
 *
 * The SERVER decides which repository an attempt id is a checkout of
 * (code-explorer's `objectStoreRoot`, by the attempt's workspace kind): an
 * equin worktree's id resolves in equin's one shared object store — the same
 * as `"main"`, and still after the checkout is reaped — while a repo
 * workspace's resolves in its registered project's. So this needs no
 * workspace-kind awareness, and a surface with no conversation in scope (task
 * descriptions, Debug → Memory) keeps reading `"main"`.
 */
export function useCommitWorktree(): string | null {
  const checkout = useContentCheckout();
  switch (checkout.state) {
    case "outside":
      return DEFAULT_WORKTREE;
    case "pending":
      return null;
    case "known":
      return checkout.workspace.workspace;
  }
}
