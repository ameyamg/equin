import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { listCandidateSources } from "@plugins/framework/plugins/tooling/plugins/checks/core";
import type {
  Check,
  CheckResult,
} from "@plugins/framework/plugins/tooling/core";
import { compareCounts, isSource, railTokenCount, RULE } from "./rail-tokens";

// Wedge-breaker for metadata-only git reads; see format/core's
// `GIT_TIMEOUT_MS` for why it is generous.
const GIT_TIMEOUT_MS = 60_000;

/** A git read that must succeed: its stdout, or a throw naming the failure. */
async function git(
  root: string,
  args: string[],
  stdin?: string,
): Promise<string> {
  const result = await spawnCaptured(["git", ...args], {
    cwd: root,
    timeoutMs: GIT_TIMEOUT_MS,
    ...(stdin === undefined ? {} : { stdin }),
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed in ${root} (${result.ended}): ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

const lines = (text: string) => text.split("\n").filter((l) => l.length > 0);

/** The line `git cat-file --batch` writes before each file: its path. */
const MARK = "<<<rail-tokens-file ";
const MARK_END = ">>>";

/**
 * The rail tokens `paths` held at commit `base` (a path the base lacks holds
 * none). Two git reads: which of them exist there, then their contents in one
 * batch.
 */
async function countsAtBase(
  root: string,
  base: string,
  paths: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (paths.length === 0) return counts;
  const existing = lines(
    await git(root, ["ls-tree", "-r", "--name-only", base, "--", ...paths]),
  );
  if (existing.length === 0) return counts;
  const out = await git(
    root,
    ["cat-file", `--batch=${MARK}%(rest)${MARK_END}`],
    existing.map((path) => `${base}:${path} ${path}\n`).join(""),
  );
  let path: string | null = null;
  let held: string[] = [];
  const flush = () => {
    if (path !== null) counts.set(path, railTokenCount(held.join("\n")));
  };
  for (const line of out.split("\n")) {
    if (line.startsWith(MARK) && line.endsWith(MARK_END)) {
      flush();
      path = line.slice(MARK.length, -MARK_END.length);
      held = [];
    } else held.push(line);
  }
  flush();
  if (counts.size !== existing.length) {
    throw new Error(
      `git cat-file returned ${counts.size} of ${existing.length} files at ${base}`,
    );
  }
  return counts;
}

/**
 * `rail:tokens-only-shrink` — the number of rail tokens written in source (a
 * rail class, a `--rail-*` variable, a `railClass(…)` call; comments left out)
 * is not larger than at the merge base with `main`.
 *
 * The rail is being replaced by the surface parts' edge protocol, one reader
 * family at a time (research/2026-12-07-global-one-spacing-system-rail-deletion.md):
 * for the length of that path both systems are alive and each publishes the
 * other. This is what keeps the path from stalling half-way with more
 * duplication than it started with. It is the primitives' half of the ratchet
 * (they are where the tokens are); `rail/no-rail-in-feature` refuses the class
 * in feature code outright, and what feature code still holds is counted here
 * too.
 *
 * Not counted: tests, e2e scripts, generated files, and what exempts itself —
 * the rail's own definition (the `rail` plugin, the app stylesheet's
 * utilities: deleted last) and the path's parity proof, which writes every
 * rail class to measure it. Those exemptions only shrink too
 * (`surface-parts:debt-only-shrinks`). The total is held, not each file:
 * moving a use between files is free.
 *
 * No flaw: "this number may only go down" is a fact about two commits, which
 * no type or API can state. It goes with the rail.
 */
const tokensOnlyShrink: Check = {
  id: RULE,
  description:
    "the number of rail classes and --rail-* variables written in source does not grow past the merge base with main",
  outOfScope: ["test", "e2e", "generated", "research"],
  exemptable: {
    [RULE]:
      "writes rail classes or variables that the shrink-only count leaves out — the rail's own definition, or a proof that measures the rail",
  },

  // The verdict reads `git merge-base`, a ref read the working-tree hash does
  // not cover: main advancing must re-run this. Same shape as
  // `surface-parts:debt-only-shrinks`'s.
  cacheSignature() {
    try {
      const proc = Bun.spawnSync(["git", "merge-base", "HEAD", "main"], {
        cwd: process.cwd(),
        stdout: "pipe",
        stderr: "pipe",
      });
      if (!proc.success) return null;
      const base = proc.stdout.toString().trim();
      return base.length > 0 ? base : null;
      // eslint-disable-next-line promise-safety/no-bare-catch, promise-safety/no-absorbed-failure -- a signature is a pure best-effort optimization; any failure (no git, no main ref) safely degrades to "never cache" (return null), which only re-runs the check
    } catch {
      return null;
    }
  },

  async run(ctx): Promise<CheckResult> {
    const repo = await ctx.repo();
    const root = repo.root;
    const exempt = await ctx.exempt(RULE);
    const base = (await git(root, ["merge-base", "HEAD", "main"])).trim();
    if (base.length === 0) {
      throw new Error(`git merge-base HEAD main produced no sha in ${root}`);
    }
    const counted = (path: string) => isSource(path) && !exempt.skips(path);

    // Now: every source file naming a rail at all (untracked ones included).
    const after = new Map<string, number>();
    const sources = await listCandidateSources({
      root,
      grepArg: "rail",
      fixed: true,
      pathspecs: ["*.ts", "*.tsx", "*.css"],
    });
    for (const { rel, src } of sources) {
      if (!counted(rel)) continue;
      const n = railTokenCount(src);
      if (n > 0) after.set(rel, n);
    }
    // At the base: those same files, and the ones changed since (a file that
    // lost its last token, or was deleted, is in no listing of today's tree).
    const changed = lines(
      await git(root, ["diff", "--name-only", "--no-renames", base]),
    ).filter(counted);
    const before = await countsAtBase(root, base, [
      ...new Set([...after.keys(), ...changed]),
    ]);

    const verdict = compareCounts(before, after);
    if (verdict.after <= verdict.before) return { ok: true };
    return {
      ok: false,
      message:
        `source writes ${verdict.after} rail tokens in the files compared; the merge base ${base.slice(0, 10)} wrote ${verdict.before}. Files that grew:\n    ` +
        verdict.grew
          .map((g) => `${g.path}: ${g.before} → ${g.after}`)
          .join("\n    "),
      hint: "The rail only shrinks: a primitive that needs to know where its region's edges are reads the surface parts' edge protocol (--part-out-edge-start/-end, --part-owed-start/-end, --part-end: plugins/primitives/plugins/css/plugins/surface-parts/CLAUDE.md, \"The edge protocol\"), which every region publishes beside the rail. A new region is a surface part or a skin of one, never a new rail class.",
    };
  },
};

export default tokensOnlyShrink;
