import { initStore } from "./store";
import { getEncryptionKey } from "./key-store";
import { migrateLegacyAuthTokens } from "./migrate-auth-tokens";
import { agentRuns } from "./agent-runs-default";
import { SecretsKeychainLockedError } from "@plugins/infra/plugins/secrets/core";

let booted = false;
let resolveReady: () => void;
/**
 * Resolves when the encryption key is loaded and the store is hydrated. Used
 * by sibling central plugins (auth) so their own onReady can `await ready`
 * regardless of the order plugins start in.
 */
export const ready: Promise<void> = new Promise<void>((r) => {
  resolveReady = r;
});

export async function onReady(): Promise<void> {
  if (booted) return;
  booted = true;

  try {
    await getEncryptionKey();
  } catch (err) {
    if (err instanceof SecretsKeychainLockedError) {
      console.error(`[secrets] ${err.message}`);
    } else {
      console.error("[secrets] failed to resolve encryption key:", err);
    }
    // Resolve anyway — downstream HTTP handlers will surface their own errors
    // when they try to read/write.
    resolveReady();
    return;
  }

  try {
    await initStore();
  } catch (err) {
    console.error("[secrets] failed to initialize store:", err);
    resolveReady();
    return;
  }

  // Agent runs a previous central opened: their agents and sockets go before
  // any handler is reachable (a run is never resumed across a restart — its
  // opener's close then answers `gone`). A failure here is loud and does not
  // block the store: the leftovers' keys expire on their own `-t`.
  try {
    const swept = await agentRuns.sweep();
    if (swept > 0)
      console.log(`[secrets] swept ${swept} leftover agent run(s)`);
    // eslint-disable-next-line promise-safety/no-bare-catch
  } catch (err) {
    console.error("[secrets] sweeping leftover agent runs failed:", err);
  }

  try {
    const result = await migrateLegacyAuthTokens();
    if (result === "migrated") {
      console.log("[secrets] migrated legacy auth tokens into secrets store");
    }
    // eslint-disable-next-line promise-safety/no-bare-catch
  } catch (err) {
    console.error("[secrets] legacy auth-token migration failed:", err);
  }

  resolveReady();
}
