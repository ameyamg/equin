import {
  type AppPath,
  joinAppPath,
} from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  exists,
  readFile,
  realpath,
} from "@plugins/packages/plugins/timed-fs/core";
import {
  hostTarget,
  type DepSource,
  type DepTarget,
  type Ready,
} from "@plugins/infra/plugins/deps/deps";
import { parse, printParseErrorCode, type ParseError } from "jsonc-parser";

/** The npm updater's id (`infra/deps/npm`): what moves the package's version in bun.lock. */
const NPM_UPDATER = "npm";

/** Where the package sits inside an install's `env/`. */
const PACKAGE_DIR = "package";

const MINUTE = 60_000;

/** One npm package, copied out of a workspace's `node_modules`. */
export interface PackageCopySource extends DepSource<"package-copy"> {
  /** The repo-relative workspace whose `node_modules` holds the package. */
  readonly workspace: string;
  /**
   * The name the workspace declares the package under, for the host's target
   * (`@embedded-postgres/darwin-arm64`): its `node_modules` dir and its
   * `bun.lock` key. An npm alias's own name
   * (`"embedded-postgres-previous-darwin-arm64": "npm:@embedded-postgres/darwin-arm64@^18.7.0-beta.19"`)
   * is one too: the registry package it installs is read from the lock entry,
   * never restated.
   */
  readonly packageName: (target: DepTarget) => string;
  readonly updater: typeof NPM_UPDATER;
  readonly movedAs: (target: DepTarget) => string;
}

const PackageJsonSchema = z.object({ name: z.string(), version: z.string() });

/**
 * The installer kind for an npm package something OUTSIDE the checkout runs —
 * a host daemon's native binary (Postgres, PgBouncer) — so the bytes it runs
 * are a copy no `bun install` in the checkout can replace under it.
 *
 * - **Identity**: the package's `bun.lock` entry (name, version, integrity)
 *   and the target. Another package moving in the lock is not a new install;
 *   a new version or build of this one is. Only the package itself is copied,
 *   so it must be self-contained (a native binary package, which declares no
 *   dependencies): one that does is refused rather than copied without them.
 * - **Install**: copy the package dir the workspace's `node_modules` resolves
 *   to (bun's store, through its link) into `env/package/`, after checking
 *   that what `node_modules` holds IS the version the lock names — a checkout
 *   whose install is behind its lock fails loudly rather than copying the
 *   wrong bytes under the right identity.
 * - **Staying current**: the npm updater moves the package's version in
 *   `bun.lock`; that is a new identity, installed when someone asks for it.
 * - **npm aliases**: `package` may name an alias (two majors of one package
 *   side by side); the lock entry says which registry package it installs,
 *   and the copy must be that package at that version.
 * - Host only: the copy is of what this host's `bun install` fetched.
 */
export function npmPackageCopy(opts: {
  workspace: string;
  package: (target: DepTarget) => string;
  admission?: { readonly none: string };
}): PackageCopySource {
  const { workspace } = opts;
  const packageName = opts.package;
  return {
    kind: "package-copy",
    label: `an npm package from ${workspace}/node_modules`,
    workspace,
    packageName,
    updater: NPM_UPDATER,
    // The npm updater moves the package under the name it is declared as (an
    // alias under the alias).
    movedAs: packageName,
    identityPaths: ["bun.lock"],
    ...(opts.admission === undefined ? {} : { admission: opts.admission }),

    async identityInputs(root) {
      const target = hostTarget();
      const name = packageName(target);
      const { entries } = await lockEntry(root, name);
      const inputs: Record<string, string> = {
        target: `${target.platform}/${target.arch}`,
        package: name,
      };
      entries.forEach((e, i) => (inputs[`lock:${i}`] = e));
      return inputs;
    },

    async install(ctx) {
      const name = packageName(hostTarget());
      const { version, installs } = await lockEntry(ctx.root, name);
      const expected = { name: installs, version };
      const linked = join(ctx.root, workspace, "node_modules", name);
      if (!(await exists(linked))) {
        throw new Error(
          `${name} is not installed at ${linked}: run \`bun install\` in ${ctx.root}`,
        );
      }
      const source = await realpath(linked);
      const found = await readManifest(source);
      if (!sameRelease(found, expected)) {
        throw new Error(
          `${linked} holds ${found.name}@${found.version}, but bun.lock names ${installs}@${version}: run \`bun install\` in ${ctx.root}`,
        );
      }
      await mkdir(ctx.dir, { recursive: true });
      const dest = join(ctx.dir, PACKAGE_DIR);
      // `cp -R` keeps the package's symlinks (versioned dylib aliases) as
      // links and its files' modes (the executables).
      await ctx.run(["cp", "-R", source, dest], {
        cwd: ctx.root,
        env: { ...process.env },
        timeoutMs: 10 * MINUTE,
      });
      const copied = await readManifest(dest);
      if (!sameRelease(copied, expected)) {
        throw new Error(
          `the copy at ${dest} reads ${copied.name}@${copied.version}, not ${installs}@${version}: ${source} changed while it was copied`,
        );
      }
      ctx.log(
        `copied ${installs}@${version}${installs === name ? "" : ` (as ${name})`} from ${source}`,
      );
    },

    isIntact: (dir) => exists(join(dir, PACKAGE_DIR, "package.json")),

    // The version the lock names, and the one the copy's own package.json
    // carries — so a pin reads "18.1.0 → 18.6.0", not two identities.
    version: {
      declared: async (root) =>
        (await lockEntry(root, packageName(hostTarget()))).version,
      installed: async (dir) =>
        (await readManifest(join(dir, PACKAGE_DIR))).version,
    },
  };
}

/** One `packages` entry: `[ "<name>@<version>", registry, info, integrity ]`. */
const EntrySchema = z.array(z.unknown()).min(1);

const InfoSchema = z
  .object({
    dependencies: z.record(z.string(), z.string()).optional(),
    optionalDependencies: z.record(z.string(), z.string()).optional(),
    peerDependencies: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

/**
 * The package's `bun.lock` entry (canonical JSON, for the identity), the
 * registry package it installs (`installs`: `name` itself, or an npm alias's
 * target — the lock keys an alias by its declared name and its ident by the
 * package) and the version it names. Read here rather than through the npm
 * updater's lock reader: this kind is imported by the database plugins every
 * composition loads, and the updater's subtree is not one they may drag in.
 *
 * Only the one entry is parsed ({@link packagesEntryText}), never the whole
 * lock: main's is ~1 MB, and parsing it whole took 20–40 ms of the serving
 * thread per call, called twice per daemon dependency by every
 * `deps.daemon-binaries` load and once per package-copy dependency by every
 * `deps.states` load — 9 of main's 15 event-loop stalls on 2026-12-11
 * (540–640 ms each, 5.3 s in all) were these parses, most of them while tabs
 * replayed their reads after a restart.
 */
async function lockEntry(
  root: string,
  name: string,
): Promise<{ entries: string[]; installs: string; version: string }> {
  const text = await readFile(join(root, "bun.lock"), "utf-8");
  const found = packagesEntryText(text, name);
  if (found === null) {
    throw new Error(
      `bun.lock in ${root} has no entry for ${name}: declare it in its workspace's package.json and run \`bun install\``,
    );
  }
  const errors: ParseError[] = [];
  const raw: unknown = parse(found, errors, { allowTrailingComma: true });
  if (errors.length > 0) {
    throw new Error(
      `bun.lock in ${root}: the entry for ${name} does not parse: ${errors.map((e) => `${printParseErrorCode(e.error)} at ${e.offset}`).join(", ")}`,
    );
  }
  const entry = EntrySchema.parse(raw);
  const ident = entry[0];
  // `<package>@<version>` — the version after the LAST `@` (a scoped name
  // carries its own first); a workspace link (`@workspace:`) is not a package.
  const at = typeof ident === "string" ? ident.lastIndexOf("@") : -1;
  if (typeof ident !== "string" || at <= 0 || ident.includes("@workspace:")) {
    throw new Error(
      `bun.lock in ${root} has no entry for ${name}: declare it in its workspace's package.json and run \`bun install\``,
    );
  }
  const info = InfoSchema.safeParse(entry[2] ?? {});
  const needs = info.success
    ? [
        ...Object.keys(info.data.dependencies ?? {}),
        ...Object.keys(info.data.optionalDependencies ?? {}),
        ...Object.keys(info.data.peerDependencies ?? {}),
      ]
    : [];
  if (needs.length > 0) {
    throw new Error(
      `${name} depends on ${needs.join(", ")}: a package copy carries the package alone, so it only copies a self-contained one`,
    );
  }
  return {
    entries: [JSON.stringify(entry)],
    installs: ident.slice(0, at),
    version: ident.slice(at + 1),
  };
}

/**
 * The text of `name`'s value in the lock's `packages` object — the array
 * after its key — or `null` when it has none. Found by the key itself rather
 * than by parsing what precedes it: in a lock, the only key whose value is an
 * array, after `"packages"`, is a package entry (a workspace's dependency
 * maps and an entry's own info map names to strings or objects, which are
 * skipped — and an info map's `os` / `cpu` arrays, which open with no
 * `<name>@<version>` ident). Whitespace-agnostic, so a pretty-printed or a compact lock reads
 * the same. Exported for its test.
 */
export function packagesEntryText(text: string, name: string): string | null {
  const packages = /"packages"\s*:\s*\{/.exec(text);
  if (packages === null) {
    throw new Error("bun.lock has no `packages` object");
  }
  const key = JSON.stringify(name);
  let from = packages.index + packages[0].length;
  for (;;) {
    const at = text.indexOf(key, from);
    if (at === -1) return null;
    from = at + key.length;
    const value = /^\s*:\s*\[/.exec(text.slice(from, from + 64));
    if (value === null) continue;
    const start = from + value[0].length - 1;
    const entry = text.slice(start, arrayEnd(text, start, name));
    // An entry's info map holds arrays too (`os`, `cpu`): an entry is the
    // array whose first element is its `<name>@<version>` ident.
    if (/^\[\s*"[^"]+@/.test(entry)) return entry;
  }
}

/** The offset just past the `]` closing the array that opens at `start`. */
function arrayEnd(text: string, start: number, name: string): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  throw new Error(`bun.lock: the entry for ${name} is never closed`);
}

type Release = z.infer<typeof PackageJsonSchema>;

function sameRelease(a: Release, b: Release): boolean {
  return a.name === b.name && a.version === b.version;
}

async function readManifest(packageDir: string): Promise<Release> {
  return PackageJsonSchema.parse(
    JSON.parse(await readFile(join(packageDir, "package.json"), "utf-8")),
  );
}

/** The copied package's root (its `package.json` sits there). */
export function packageCopyDir(ready: Ready<PackageCopySource>): AppPath {
  return joinAppPath(ready.dir, PACKAGE_DIR);
}

/** The copied package's version, as its own `package.json` says. */
export async function packageCopyVersion(
  ready: Ready<PackageCopySource>,
): Promise<string> {
  return (await readManifest(packageCopyDir(ready))).version;
}
