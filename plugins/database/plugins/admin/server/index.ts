import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export {
  getAdminPool,
  closeAdminPool,
  distinctClusters,
  openShortLivedClient,
  openHeldClient,
  connectionString,
} from "./internal/pool";
export {
  listDatabases,
  listDatabasesByCluster,
  databaseExists,
  findNamespaceDatabase,
  dropDatabase,
  dropNamespaceDatabase,
  dropDatabaseIfIdle,
  ensureDatabase,
  recreateDatabase,
  countActiveConnections,
  inspectDatabase,
} from "./internal/databases";
export type {
  DatabaseSize,
  DatabaseState,
  DatabaseToDrop,
  UnservedDatabase,
} from "./internal/databases";
export { forkDatabase, moveDatabase } from "./internal/fork";
export {
  moveDatabaseToDeclaredLocale,
  revertLocaleMove,
  dropLocaleMoveBackup,
  relocaleBackupName,
} from "./internal/relocale";
export type { RelocaleOutcome, RelocaleTimings } from "./internal/relocale";
export type { ForkOutcome } from "./internal/fork";
// What the fork found while matching the declared set against the source
// catalog: `ForkPlanError` is the deterministic refusal (see ./internal/fork-plan
// for the two states that earn it), and the rest (tables left out for a link included) is what a caller with a human
// or a bell should surface.
export {
  describeLeftOutForLink,
  describeUndeclaredCopy,
  describeUndeclaredSchema,
  ForkPlanError,
} from "./internal/fork-plan";
// The table-level closure rule as pure data in, links out — what the build-time
// `admin:exclusions-closed` check runs over the drizzle schema, so a declaration
// leaving a foreign key dangling is refused in the change that writes it.
export {
  APP_SCHEMA,
  describeKeptLinks,
  keptLinksToLeftOut,
} from "./internal/catalog-plan";
export type {
  CatalogForeignKey,
  KeptLinkToLeftOut,
  SchemaCatalog,
} from "./internal/catalog-plan";
export type {
  ForkPlan,
  UndeclaredCopy,
  UndeclaredSchema,
} from "./internal/fork-plan";
// A plugin declares "don't fork my data" for its own table / schema (see
// ./internal/fork-exclusion for the trade this makes); `forkExclusions` (the
// data lists, as the build wrote them) is the declared set every
// `forkDatabase` caller passes; `forkExclusionsFrom` reads the code side.
export {
  ExcludeFromFork,
  ExcludeSchemaDataFromFork,
  KeepInFork,
  FORK_TABLE_BUDGET_BYTES,
  forkExclusions,
  forkExclusionsFrom,
} from "./internal/fork-exclusion";
export type {
  ForkExclusions,
  ForkSchemaExclusion,
} from "./internal/fork-exclusion";
// A column states the value a fork writes into its copied rows: state about
// work in flight in the source that no process of the fork will finish.
export { SettleOnFork } from "./internal/fork-settle";
export type { ForkSettle, ForkSettleValue } from "./internal/fork-settle";
export { forkTempPrefix, isForkTempName } from "./internal/temp-name";
export { reclaimForkTemp } from "./internal/fork-lease";
export { backupDatabase, inspectBackup } from "./internal/backup";
export type { BackupInfo, TableStat } from "./internal/backup";
// `BackupPlanError` is the backup's deterministic refusal, in strict mode only
// (the running namespace's own database): a kept table links to a table whose
// rows are left out, so the archive could not be restored. Any other database
// keeps those rows instead and reports them as `keptForLinks`.
export { BackupPlanError } from "./internal/backup-plan";
export type { BackupPlan, KeptForLink } from "./internal/backup-plan";
// A plugin declares "my rows can be left out of the backup" for its own table
// (see ./internal/backup-exclusion for the two reasons that qualify);
// `backupExclusions` is the collected set every `backupDatabase` caller passes.
export {
  ExcludeFromBackup,
  backupExclusions,
} from "./internal/backup-exclusion";
export type { BackupExclusions } from "./internal/backup-exclusion";

export default {
  description:
    "Admin operations for the database plugin — fork, backup, drop, list.",
} satisfies ServerPluginDefinition;
