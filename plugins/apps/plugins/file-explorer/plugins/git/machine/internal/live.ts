import { acquireCheckoutWatch } from "@plugins/infra/plugins/git/plugins/checkout-watch/server";
import { acquireDirWatch } from "@plugins/infra/plugins/file-watcher/server";
import { serveValue } from "@plugins/network/plugins/live/machine";
import {
  fileExplorerGitIgnored,
  fileExplorerGitStatus,
  type GitStatus,
} from "../../shared/resources";
import { assertCheckoutRoot } from "./checkout";
import {
  folderIn,
  movesIgnoredEntries,
  movesIgnoreRules,
  readIgnoredEntries,
} from "./ignored";
import { computeGitStatus } from "./status";
import { gitStatusWatch } from "./status-watch";

async function loadGitStatus({ root }: { root: string }): Promise<GitStatus> {
  await assertCheckoutRoot(root);
  return computeGitStatus(root);
}

/**
 * A checkout's git status, pushed. The truth is the working tree and the git
 * dir, written by any process (an editor, an agent, `git commit`), so the push
 * comes from the checkout watch (working tree + git dir, shared with every
 * other reader of the checkout) for as long as anyone is subscribed — never a
 * poll. External, and bounded by what changed in the checkout. Each push reads
 * the status once; an answer equal to the last one sends nothing.
 */
export const gitStatusServed = serveValue(fileExplorerGitStatus, {
  source: "external",
  changes: "notified",
  loader: loadGitStatus,
  whileSubscribed: async ({ root }, notify) => {
    await assertCheckoutRoot(root);
    return acquireCheckoutWatch(root, gitStatusWatch(notify));
  },
});

/**
 * What git ignores in one folder the browser lists, pushed. Its truth is the
 * entries of the folder and of its subfolders, and the checkout's ignore
 * rules, so the push comes from a watch of the folder's tree (riding the
 * checkout watch's tree watch, opened first) filtered to those two levels, and
 * the checkout watch's `.gitignore` / git-dir changes — never a poll, and
 * never a recompute for a change that cannot move a name's verdict: one
 * deeper in the tree, a file's content, or a write inside a git dir
 * ({@link movesIgnoredEntries}). A lost watch re-reads.
 */
export const gitIgnoredServed = serveValue(fileExplorerGitIgnored, {
  source: "external",
  changes: "notified",
  loader: async ({ root, dir }) => {
    await assertCheckoutRoot(root);
    return readIgnoredEntries(root, dir);
  },
  whileSubscribed: async ({ root, dir }, notify) => {
    await assertCheckoutRoot(root);
    const abs = folderIn(root, dir);
    const releaseRules = await acquireCheckoutWatch(root, {
      refs: { also: [] },
      onChange: (changes) => {
        if (changes.some(movesIgnoreRules)) notify();
      },
      onResync: () => notify(),
    });
    try {
      // The checkout watch keeps the checkout's tree watch open, so this one
      // rides it: no second native watch. Raw changes, ignored paths
      // included — they are what this value is about.
      const releaseTree = await acquireDirWatch({
        dir: abs,
        scope: "subtree",
        onChange: (events) => {
          if (events.some((e) => movesIgnoredEntries(abs, e))) notify();
        },
        onLost: () => notify(),
      });
      return () => {
        releaseTree();
        releaseRules();
      };
    } catch (err) {
      releaseRules();
      throw err;
    }
  },
});
