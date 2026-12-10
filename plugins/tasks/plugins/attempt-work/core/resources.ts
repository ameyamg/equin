import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { AttemptWorkPayloadSchema } from "./protocol";

// Where one attempt stands relative to `main`. The payload is a
// `Resolvable<AttemptWork>`: an attempt nobody can measure is a settled
// `{ resolved: false, reason }` — never a zeroed `AttemptWork`, which would be
// indistinguishable from an attempt with nothing at stake (and would offer the
// destructive drop over work nobody has measured). Not loaded yet is `pending`.
// It is measured from git, so only the desktop app answers it (`needsMachine`):
// a reader under an in-browser server gets `unavailable`.
export const attemptWork = liveValue("attempt-work", {
  schema: AttemptWorkPayloadSchema,
  params: ["attemptId"],
  needsMachine: { feature: "Comparing the branch with main" },
});

// A ref of a registered PROJECT's repository moved — its `main`, or the
// branch of a repo workspace's checkout someone is looking at. git-watcher
// follows equin's refs only (`git-watcher.refHead`); this is the same signal
// for the checkouts of other repositories, heard through their checkout
// watches while an attempt's standing or commits graph is on screen.
// Server-only: its readers are other values' `recomputeOn`. The value is the
// number of moves this process has heard — a signal, never a count to read.
export const repositoryRefs = liveValue("attempt-work.repository-refs", {
  schema: z.object({ heard: z.number().int().nonnegative() }),
  needsMachine: { feature: "Hearing a project's refs move" },
});
