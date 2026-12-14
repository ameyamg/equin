import { declaredUpdaters } from "@plugins/infra/plugins/deps/plugins/updates/server";
import {
  putBackThisWorktree,
  upgradeThisWorktree,
} from "@plugins/infra/plugins/deps/plugins/updates/cli";
import type { Cooldown } from "@plugins/infra/plugins/deps/plugins/updates/core";

/**
 * The body of `deps upgrade`, in its own module because it imports the
 * updates plugin's server barrel statically: that barrel evaluates config
 * needing the runtime namespace, so this module may only load inside
 * `runExec` (see `./upgrade.ts`).
 *
 * No `id`: every declared updater, as one batch. An `id`: that updater alone,
 * optionally restricted to `only`. `cooldown`: `skip` for `--skip-cooldown`.
 * `putBack`: only put back what a run that died left in place.
 */
export async function upgrade(
  id: string | undefined,
  only: readonly string[] | undefined,
  cooldown: Cooldown,
  putBack: boolean,
): Promise<void> {
  const updaters = declaredUpdaters();
  const updaterOf = (uid: string) => updaters.find((u) => u.id === uid);
  if (putBack) {
    if (id !== undefined || only !== undefined)
      throw new Error("`--put-back` takes no updater and no `--only`.");
    await putBackThisWorktree(updaterOf);
    return;
  }
  if (id === undefined) {
    if (only !== undefined)
      throw new Error(
        "`--only` names one updater's inputs: name the updater too.",
      );
    if (updaters.length === 0) throw new Error("No updater is declared.");
    await upgradeThisWorktree(
      updaters.map((updater) => ({ updater })),
      { cooldown, updaterOf },
    );
    return;
  }
  const updater = updaters.find((u) => u.id === id);
  if (updater === undefined) {
    throw new Error(
      `No updater ${JSON.stringify(id)}. Updaters: ${updaters.map((u) => u.id).join(", ") || "none"}.`,
    );
  }
  await upgradeThisWorktree([{ updater, only }], { cooldown, updaterOf });
}
