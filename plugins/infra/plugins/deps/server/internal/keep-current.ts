import { defineWarmup } from "@plugins/infra/plugins/warmup/server";
import { Log } from "@plugins/primitives/plugins/log-channels/server";
import { declaredDeps, depState, isDepKept } from "../../deps";
import { requestDep } from "./install-job";

const log = Log.channel("deps-keep-current");

/**
 * Keeps every dependency a person installed (a kept one: `markDepKept`)
 * installed at the identity main declares now. An upgrade that moves its lock
 * files (or the toolchain) makes a new identity, which nothing installs on its
 * own; main's backend restarts after every advance, so this runs once per new
 * main and asks for each kept dependency whose current identity is `absent`.
 *
 * `failed` is left alone: the last install at this identity threw, and
 * retrying it on every boot would turn a broken install into a loop. It stays
 * visible (the row, the dictation button's Retry) until a person retries.
 * Derives an identity only for kept dependencies.
 */
export const depsKeepCurrentWarmup = defineWarmup({
  name: "deps.keep-current",
  description:
    "Installs the new version of every optional dependency you installed (such as on-device dictation) after an upgrade moved it, so it stays set up.",
  scope: "host",
  async run() {
    for (const dep of await declaredDeps()) {
      if (!(await isDepKept(dep))) continue;
      const state = await depState(dep);
      if (state.kind !== "absent") continue;
      log.publish(`${dep.id} moved to a new identity; installing it`);
      await requestDep(dep);
    }
  },
});
