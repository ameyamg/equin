import type {
  Check,
  CheckContext,
  CheckResult,
} from "@plugins/framework/plugins/tooling/core";

/**
 * The function the repo's playwright-core patch adds: it applies an agent
 * session's EQUIN_AGENT_BROWSER_MARK to every browser context that Playwright
 * creates (see request-origin's CLAUDE.md, "An agent session's own browsers").
 */
const PATCH_MARKER = "function equinMarkAgentBrowsers(";

/**
 * The locked playwright-core must be the version the mark patch is keyed to.
 * bun keys a patch by exact version, so an upgrade that does not re-make the
 * patch installs an unpatched Playwright: every agent script that launches
 * its own browser would be the user to main again, and nothing would say so.
 *
 * Compensates for: the mark lives in a patch of a third-party package, not an
 * API of ours (Playwright has no hook for a process-wide context default).
 */
const playwrightMarkPatched: Check = {
  id: "request-origin:playwright-mark-patched",
  description:
    "the locked playwright-core carries the agent-browser mark patch (patchedDependencies)",
  async run(ctx: CheckContext): Promise<CheckResult> {
    const repo = await ctx.repo();
    const [lock, pkg] = await Promise.all([
      repo.read("bun.lock"),
      repo.read("package.json"),
    ]);
    if (lock === null || pkg === null)
      throw new Error("bun.lock or package.json is missing from the checkout");
    const locked = /"playwright-core": \["playwright-core@([^"]+)"/.exec(lock);
    if (locked === null)
      throw new Error(
        "bun.lock names no playwright-core package entry; the lock's format changed under this check",
      );
    const version = locked[1]!;
    const patches = (
      JSON.parse(pkg) as { patchedDependencies?: Record<string, string> }
    ).patchedDependencies;
    const patchPath = patches?.[`playwright-core@${version}`];
    const remake =
      `Re-make it for this version: \`bun patch playwright-core@${version}\`, ` +
      `carry \`equinMarkAgentBrowsers\` over from the old patch (its listener and the call in the client Connection's constructor), ` +
      `then \`bun patch --commit …\`.`;
    if (patchPath === undefined)
      return {
        ok: false,
        message: `playwright-core@${version} is locked but package.json patches no such version, so agents' own browsers are unmarked. ${remake}`,
      };
    const patch = await repo.read(patchPath);
    if (patch === null || !patch.includes(PATCH_MARKER))
      return {
        ok: false,
        message: `${patchPath} does not add ${PATCH_MARKER.slice(0, -1)}. ${remake}`,
      };
    return { ok: true };
  },
};

export default playwrightMarkPatched;
