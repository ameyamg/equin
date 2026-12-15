import { basename, dirname, join } from "node:path";
import { realpathSync } from "@plugins/packages/plugins/timed-fs/core";

/**
 * Where an absolute path really lands: the real path (every symlink followed,
 * the on-disk letter case — APFS is case-insensitive) of its nearest existing
 * ancestor, with the part that does not exist yet appended as spelled. A part
 * that does not exist holds no symlink, so this is where a write to `p` goes.
 *
 * The one way the guards compare a path against a boundary (main's roots, the
 * workspace). Comparing paths as spelled let a write reach main through any
 * symlink to it — `main-slots/current/<ns>`, the legacy data-root name linked
 * to the data root, a link an agent made inside its own worktree
 * (task-1797363046).
 *
 * A path naming an existing symlink resolves THROUGH it: an `rm` of a link to
 * main is judged as a write to main. Fail-closed on purpose — the guards
 * cannot tell an op that writes the link from one that writes through it.
 *
 * `p` must already be absolute and lexically normalized (the shell parser
 * resolves every target against its effective cwd). Lexical normalization
 * reads `link/..` as the link's parent, where the kernel reads the target's
 * parent; a path spelled that way is judged as spelled.
 */
export function realTargetSync(p: string): string {
  let head = p;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = realpathSync.native(head);
      return tail.length === 0 ? real : join(real, ...tail.reverse());
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      // Not there (or a file where a directory was named, or a link loop):
      // nothing below it exists, so step up and resolve the parent.
      if (code !== "ENOENT" && code !== "ENOTDIR" && code !== "ELOOP")
        throw err;
    }
    const parent = dirname(head);
    if (parent === head) return p;
    tail.push(basename(head));
    head = parent;
  }
}

/** `p` is `dir` or below it. Both must be real paths (`realTargetSync`). */
export function isWithin(p: string, dir: string): boolean {
  return p === dir || p.startsWith(dir === "/" ? "/" : `${dir}/`);
}
