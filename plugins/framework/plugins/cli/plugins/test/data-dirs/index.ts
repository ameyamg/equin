import { defineDataDir } from "@plugins/infra/plugins/paths/core";

/**
 * The test harvest: one `<opId>.json` per finished `./equin test` run
 * (`TestRunRecord`, core `run-record.ts`), written by the run that led it.
 * Every backend ingests the directory into its own tables (`debug/tests`),
 * which is how a run in any worktree reaches every page.
 *
 * Host-global on purpose: a run on code that later lands on main unchanged is
 * a verdict on main — its digest says so — wherever it ran.
 */
export const testRunRecordsDir = defineDataDir({
  kind: "state",
  name: "test-runs",
  owner: "framework/cli/test",
  description:
    "Harvested `./equin test` verdicts, one JSON record per run (each test file's outcome under its import-closure digest), ingested by every backend's Debug → Tests page",
  // A record is ingested within seconds by every running backend; a backend
  // that was down re-reads the dir at boot. Deleting one loses that run's
  // verdicts for backends that never ingested it — observability, never
  // correctness. Writers prune past 14 days themselves.
  reclaim: { kind: "ttl", ttlDays: 14 },
});

/**
 * vitest's module cache (`fsModuleCache`: each transformed module, keyed by its
 * absolute path, its content and the config), one `<namespace>/` per checkout
 * namespace. Outside every checkout on purpose: vitest's default,
 * `node_modules/.vitest-cache`, sits under the checkout root that main's
 * checkout watch follows, and a cold jsdom run writes it as tens of thousands
 * of file events (28,186 for two files, measured) — enough for fseventsd to
 * drop that stream's events ("Events were dropped by the FSEvents client").
 * The runner removes a namespace's dir once that namespace is gone.
 *
 * @see plugins/framework/plugins/cli/plugins/test/cli/vitest-cache.ts
 */
export const vitestModuleCacheDir = defineDataDir({
  kind: "cache",
  name: "vitest-modules",
  owner: "framework/cli/test",
  description:
    "vitest's transformed-module cache, one dir per checkout namespace (each holds only its own checkout's paths); a dead namespace's dir is removed by the next `./equin test` with jsdom files",
  // A lost entry is re-transformed on the next run (a cold run of two jsdom
  // files took 19 s against 8 s warm).
  reclaim: { kind: "safe" },
});

export default [testRunRecordsDir, vitestModuleCacheDir];
