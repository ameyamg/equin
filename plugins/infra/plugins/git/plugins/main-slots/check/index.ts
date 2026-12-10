import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { join } from "node:path";
import type { Check } from "@plugins/framework/plugins/tooling/core";
import { getWorktreeRoot } from "@plugins/infra/plugins/spawn/core";
import { DRAIN_NOTES_DIR } from "@plugins/infra/plugins/paths/core";

const GATEWAY_FILE = "gateway/drain_note.go";

/** `const drainNotesSubdir = "<name>"` — the Go constant's declaration. */
const GO_CONSTANT = /\bdrainNotesSubdir\s*=\s*"([^"]+)"/;

/**
 * The gateway (Go) writes a drain note where main-slots' reclaim
 * (TypeScript) reads it, and Go cannot import the TypeScript constant. A
 * drift is silent: every slow-drain report would lose what held the drain.
 */
const drainNotesInSync: Check = {
  id: "main-slots:drain-notes-in-sync",
  description:
    "The gateway's drain-notes dir (drainNotesSubdir in gateway/drain_note.go) must be the one main-slots' reclaim reads (DRAIN_NOTES_DIR in infra/paths/core)",
  async run() {
    const root = await getWorktreeRoot();
    const text = await readFile(join(root, GATEWAY_FILE), "utf8");
    const go = GO_CONSTANT.exec(text)?.[1];
    if (go === DRAIN_NOTES_DIR) return { ok: true };
    return {
      ok: false,
      message:
        go === undefined
          ? `${GATEWAY_FILE} declares no \`drainNotesSubdir = "…"\` constant`
          : `the gateway's drainNotesSubdir is "${go}" but DRAIN_NOTES_DIR is "${DRAIN_NOTES_DIR}"`,
      hint: `Make ${GATEWAY_FILE}'s drainNotesSubdir and DRAIN_NOTES_DIR (plugins/infra/plugins/paths/core) agree.`,
    };
  },
};

export default [drainNotesInSync];
