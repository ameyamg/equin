import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerDirWatchHub } from "@plugins/infra/plugins/file-watcher/server/testing";
import { awaitLand, LAND_FILES, type LandOutcomeFile } from "./land-run";

let dir: string;

beforeEach(async () => {
  registerDirWatchHub();
  dir = await realpath(await mkdtemp(join(tmpdir(), "land-run-")));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const landed: LandOutcomeFile = {
  kind: "landed",
  projectName: "game",
  sha: "abc123",
  subject: "Add a level",
  checkRunId: null,
};

async function writeOutcome(o: LandOutcomeFile): Promise<void> {
  await writeFile(join(dir, LAND_FILES.outcome), JSON.stringify(o));
}

const stillRunning = async () => ({ ended: false as const });

describe("awaitLand", () => {
  test("a land still going when the call's wait ends answers running; it completes and the next call answers its outcome", async () => {
    const until = new AbortController();
    const waiting = awaitLand("land-1", dir, until.signal, stillRunning);
    // The backend is retired (or the call's bound passes): the wait ends.
    until.abort();
    expect(await waiting).toEqual({ kind: "running" });
    // The land's run goes on without the call and writes its outcome.
    await writeOutcome(landed);
    // The agent's next call (on whichever backend) answers it at once.
    const again = await awaitLand(
      "land-1",
      dir,
      new AbortController().signal,
      stillRunning,
    );
    expect(again).toEqual({ kind: "ended", outcome: landed });
  });

  test("wakes when the outcome is written while it waits", async () => {
    const waiting = awaitLand(
      "land-2",
      dir,
      new AbortController().signal,
      stillRunning,
    );
    await Bun.sleep(100);
    const refused: LandOutcomeFile = {
      kind: "refused",
      reason: "The check failed: exit 1\nNothing landed.",
    };
    await writeOutcome(refused);
    expect(await waiting).toEqual({ kind: "ended", outcome: refused });
  });

  test("a run over with no outcome is a crash, named by its run", async () => {
    const out = await awaitLand(
      "land-3",
      dir,
      new AbortController().signal,
      async () => ({ ended: true, why: "killed" }),
    );
    expect(out).toEqual({ kind: "crashed", why: "killed" });
  });
});
