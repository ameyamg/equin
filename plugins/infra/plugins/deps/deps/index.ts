// The dependency engine, host-only (it reads `paths/core` and the deps data
// dirs), so every host process — a backend, a CLI op, a check, an e2e script —
// reaches it without booting a backend, and `web`/`core` cannot.
//
// What a feature uses: declare (`defineDep`, exported from the feature's own
// `deps/index.ts` and listed in its `default` array), install off the event
// loop (`ensureDep`, needing an ExecContext), take an installed one from a
// request path (`readyNow`, paired with the server barrel's `requestDep`), and
// read the state (`depState`). A host process with no ExecContext of its own
// (a check, an e2e script) installs through a `./equin deps install`
// child (`ensureDepViaCli`). Installer kinds implement `DepSource`; runners
// take a `Ready`. A release seals its `bundle` dependencies for its platform
// (`sealDep`, writing `deps.sealed.json`), and every read above resolves them
// from that manifest when the root is such a bundle (`linkSealedDep` seals an
// install this host has by reference, for a bundle that runs here). `holdDep` keeps an install
// that something outside any checkout points at (a launchd job) from the sweep
// (`sweepUnusedDeps`, run daily by the `sweep` sub-plugin). A declaration with a
// `daemon` (a host daemon's binaries) is started on the install main declares,
// falling back to the last one that started (`startDaemonDep`). A person's
// install marks a dependency kept (`markDepKept`): the server half installs
// each new identity of a kept one on main's boot, so an opt-in outlives an
// upgrade of its lock files.
export { defineDep, hostTarget, TOOLCHAIN_PATHS } from "./internal/dep";
export type {
  BundleSpec,
  DefineDepSpec,
  Dep,
  DepDaemon,
  DepSmoke,
  DepProgress,
  DepSource,
  DepTarget,
  InstallContext,
  Ready,
  SourceVersion,
  SystemPackages,
  TargetedSource,
  ToolInstalledPackages,
  ToolPackagesCheck,
} from "./internal/dep";
export {
  checkSystemPackages,
  MissingSystemPackagesError,
  systemPackagesToPrepare,
} from "./internal/system-packages";
export type {
  SetupCommand,
  SystemPackagesCheck,
} from "./internal/system-packages";
export {
  depState,
  depStateAt,
  ensureDep,
  locateDep,
  readyNow,
  removeDep,
} from "./internal/ensure";
export type {
  DepLocation,
  EnsureOptions,
  ReadyNow,
  RemoveOutcome,
} from "./internal/ensure";
export { ensureDepViaCli } from "./internal/via-cli";
export { linkSealedDep, sealDep } from "./internal/seal";
export type { SealOutcome } from "./internal/seal";
export { SEALED_MANIFEST } from "./internal/sealed";
export { heldDep, holdDep } from "./internal/hold";
export type { HeldDep, HoldDepOptions } from "./internal/hold";
export {
  daemonStatus,
  markDaemonRunningGood,
  startDaemonDep,
} from "./internal/daemon";
export type {
  DaemonFailed,
  DaemonInstall,
  DaemonStart,
  DaemonStartOutcome,
  DaemonStatus,
} from "./internal/daemon";
export { isDepKept, markDepKept, unmarkDepKept } from "./internal/kept";
export { sweepUnusedDeps } from "./internal/sweep";
export type { SweepReport } from "./internal/sweep";
export {
  declaredDep,
  declaredDeps,
  UnknownDepError,
} from "./internal/registry";
