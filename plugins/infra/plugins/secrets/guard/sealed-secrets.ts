import {
  existsSync,
  readFileSync,
  statSync,
} from "@plugins/packages/plugins/timed-fs/core";
import {
  defineGuard,
  parseShell,
} from "@plugins/framework/plugins/tooling/plugins/guards/core";
import { CLI_NAME } from "@plugins/framework/plugins/cli/plugins/cli-name/core";
import {
  KNOWN_MAIN_ONLY_SECRET_NAMESPACE_IDS,
  SEALED_SECRET_NAMESPACE_IDS,
  secretsAgentClose,
  secretsAgentOpen,
} from "../core";
import { secretAgentRunsDir } from "../data-dirs";

type ShellCall = ReturnType<typeof parseShell>["calls"][number];

/**
 * What reaches a key only main may use: the sealed and main-only namespaces
 * (central's closed records), central's run endpoints, the directory its run
 * sockets live in, and the client calls a scratch script would need to reach
 * any of them as a claimed caller.
 */
const SEALED_SECRET_TOKENS: readonly string[] = [
  ...new Set<string>([
    ...SEALED_SECRET_NAMESPACE_IDS,
    ...KNOWN_MAIN_ONLY_SECRET_NAMESPACE_IDS,
  ]),
  ...[secretsAgentOpen, secretsAgentClose].map((e) => routePath(e.route)),
  secretAgentRunsDir.spec.name,
  "withSecretAgent",
  "centralSecretStore",
];

/** `"POST /api/…"` → `"/api/…"`. */
function routePath(route: string): string {
  return route.slice(route.indexOf(" ") + 1);
}

/**
 * Compensates for: same-user agents can reach central's secret store
 * (task-1796417378-boii3t; design: research/2026-11-25-global-box-investigation-access.md §5.3).
 *
 * Central never hands a sealed namespace's value (the deploy key: root on the
 * box) over HTTP — that is the fix (rung 1): there is no endpoint left to read
 * it from. What remains reachable to a process running as the user is the
 * per-run ssh-agent central opens for a deploy, and the encrypted store itself.
 * Nothing on this computer can refuse a determined same-user process; the box
 * is the real boundary (inspect / link accounts). This guard keeps an agent —
 * or text a visitor wrote, steering one — from reaching for them by accident:
 * it refuses an agent's shell call that RUNS something (an HTTP client, an
 * interpreter, ssh tooling, `./equin run`) while naming a sealed namespace or
 * central's run endpoints, and a script it runs whose source names them.
 *
 * Strength: documentation, not a wall. It matches spellings — a script that
 * reaches the key through an import of a helper naming none of them, a
 * wrapper the executor list misses, a string built at run time all pass. The
 * walls are central (no value out, a run only while a deploy holds it) and the
 * box (inspect / link accounts).
 *
 * Reading code is never refused: `rg deploy-ssh`, `git log`, `cat` of a file
 * are not executors, so an agent working ON this code is not in the way.
 */

/**
 * Programs that execute code or speak HTTP — the ways a shell call could reach
 * central or the agent socket. Deliberately a closed allowlist of executors,
 * not a denylist of readers: a reader the list forgot is harmless, an executor
 * it forgot is the gap this guard is named for, and both kinds are listed in
 * the test.
 */
const EXECUTORS: ReadonlySet<string> = new Set([
  "curl",
  "wget",
  "http",
  "https",
  "xh",
  "nc",
  "socat",
  "bun",
  "bunx",
  "node",
  "npx",
  "deno",
  "tsx",
  "ts-node",
  "python",
  "python3",
  "ruby",
  "perl",
  "osascript",
  "ssh",
  "ssh-add",
  "scp",
  "sftp",
  "sh",
  "bash",
  "zsh",
  "eval",
  "security",
]);

/** Whether `text` names a sealed namespace or one of central's run endpoints. */
export function namedSealedToken(text: string): string | undefined {
  return SEALED_SECRET_TOKENS.find((token) => text.includes(token));
}

/**
 * The script file a call executes — `./equin run <file>` or `bun [run] <file>`
 * — resolved against the call's own cwd, when it exists as a file.
 */
function executedScript(call: ShellCall): string | undefined {
  let operand: string | undefined;
  if (call.name === CLI_NAME && call.args[0] === "run") operand = call.args[1];
  else if (call.name === "bun") {
    operand = call.args.find((a, i) =>
      i === 0 && a === "run" ? false : !a.startsWith("-"),
    );
  }
  if (operand === undefined || operand.startsWith("-")) return undefined;
  const path = operand.startsWith("/") ? operand : `${call.cwd}/${operand}`;
  if (!existsSync(path) || !statSync(path).isFile()) return undefined;
  return path;
}

function denial(what: string, token: string) {
  return {
    blocked: `${what} names \`${token}\`: a secret only main may use (the deploy key — root on the box —, the link key, account tokens…) or central's deploy-run ssh-agent.`,
    why: `Central never hands out a sealed key; only a deploy run (the Deploy app, \`./${CLI_NAME} deploy\`) opens an ssh-agent for it. Two investigations once read the deploy key from a scratch script and held production root (task-1795027202-tomf07, task-1795038446-o1bisb). Sealed: ${SEALED_SECRET_NAMESPACE_IDS.join(", ")}; main-only: ${KNOWN_MAIN_ONLY_SECRET_NAMESPACE_IDS.join(", ")}.`,
    hint: `To look at a deployed site's box, use \`./${CLI_NAME} box run '<command>'\` / \`./${CLI_NAME} box sql '<sql>'\` (read-only, audited). To deploy, ask the user to deploy from the Deploy app. Anything that needs more than reading the box is the user's call: ask them.`,
  };
}

/**
 * What a shell command names that it must not: `{ what, token }` for the first
 * sealed token a code-running command (or a script it runs) names, else
 * undefined. Pure apart from reading the scripts it runs; tested.
 */
export function judgeCommand(
  cmd: string,
  cwd: string,
): { what: string; token: string } | undefined {
  const { calls } = parseShell(cmd, cwd);
  const runsCode = calls.some(
    (c) =>
      EXECUTORS.has(c.name) || (c.name === CLI_NAME && c.args[0] === "run"),
  );
  if (!runsCode) return undefined;
  // The whole command text, not one call's args: a heredoc fed to an
  // interpreter (`bun - <<EOF …`) is input, not an argument.
  const inCommand = namedSealedToken(cmd);
  if (inCommand !== undefined)
    return { what: "This command", token: inCommand };
  for (const call of calls) {
    const script = executedScript(call);
    if (script === undefined) continue;
    const token = namedSealedToken(readFileSync(script, "utf8"));
    if (token !== undefined) return { what: `The script ${script}`, token };
  }
  return undefined;
}

export const sealedSecretGuard = defineGuard<{ command?: string }>({
  name: "sealed-secrets",
  matcher: "Bash",
  check(input, ctx) {
    if (!input.command) return null;
    const named = judgeCommand(input.command, ctx.cwd);
    return named === undefined ? null : denial(named.what, named.token);
  },
});
