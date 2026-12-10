import {
  isMachineNode,
  pluginOfNode,
} from "@plugins/framework/plugins/plugin-id/core";
import { runRegisterPhase } from "../boot-stages";
import type { LoadedServerPlugin, Registration } from "../types";

/**
 * The plugin halves a suite registers from, each keyed by its graph node — the
 * plugin path for its server half (`"conversations"`), `<path>#machine` for
 * its machine half (`"tasks/plugins/background-supervisors#machine"`) — and valued
 * by its barrel's loader, written as a literal `import()`:
 *
 *   { "page/plugins/inline-date": () => import("@plugins/page/plugins/inline-date/server") }
 *
 * The literal is the point: the suite's import closure (and so its test
 * digest) holds exactly the barrels it registers from. Looking a path up in the
 * app's generated registry instead put every server and machine barrel in it.
 */
export type PluginHalfLoaders = Readonly<
  Record<string, () => Promise<{ default: unknown }>>
>;

// Tokens this process already registered through here: the `bun test` process
// runs every suite in one process, and a registry refuses a second
// registration of the same name — so two suites naming one plugin register
// each token once.
const registered = new WeakSet<Registration>();

/** A node's registry id, as codegen writes it (`a/plugins/b#machine` → `a.b#machine`). */
function nodeId(node: string): string {
  const id = pluginOfNode(node).split("/plugins/").join(".");
  return isMachineNode(node) ? `${id}#machine` : id;
}

/**
 * Run the `register` tokens `select` keeps of the plugin halves `halves`
 * names, the way a booted desktop host does, for a headless suite (an unbooted
 * host): each half's `register` list, read from its own barrel and run through
 * the boot's own register phase (so a registry records the plugin it was
 * declared in).
 *
 * The production source, never a hand-picked token: a registry kind's own
 * testing barrel wraps this with its selector (jobs' `registerPluginJobs`), so
 * a suite names the PLUGIN, and loses the registration exactly when the plugin
 * drops it from its `register` list. Selected, not whole: a plugin's other
 * tokens (runtimes, workspace kinds) would collide with the fakes other suites
 * of the same process install.
 *
 * Idempotent per token within the process. A key naming another barrel than
 * its loader's, or a barrel with no plugin definition as its default export,
 * fails loudly.
 */
export async function registerPluginTokens(
  halves: PluginHalfLoaders,
  select: (token: Registration) => boolean,
): Promise<void> {
  for (const [node, load] of Object.entries(halves)) {
    const mod = (await load()) as { default?: LoadedServerPlugin };
    // The key and the loader are two spellings of one barrel: the key's own
    // specifier must load the very module the loader did (the runtime caches a
    // module by file, so this loads nothing new). Built from a template, so it
    // adds no edge to the suite's import closure.
    const half = isMachineNode(node) ? "machine" : "server";
    const spec = `@plugins/${pluginOfNode(node)}/${half}`;
    if ((await import(spec)) !== mod) {
      throw new Error(
        `[registerPluginTokens] "${node}"'s loader does not load ${spec} — key each half by the barrel its import() names`,
      );
    }
    if (mod.default === undefined || typeof mod.default !== "object") {
      throw new Error(
        `[registerPluginTokens] "${node}"'s loader returned no plugin definition (default export)`,
      );
    }
    const tokens = (mod.default.register ?? []).filter(
      (t) => select(t) && !registered.has(t),
    );
    // Marked once registered: a token that throws stays unmarked, and the
    // throw fails the suite.
    await runRegisterPhase([{ id: nodeId(node), register: tokens }]);
    for (const t of tokens) registered.add(t);
  }
}
