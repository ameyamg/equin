import {
  existsSync,
  readFileSync,
} from "@plugins/packages/plugins/timed-fs/core";
import {
  joinAppPath,
  type AppPath,
} from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { APP_SCOPE_DIR, CONFIG_HASH_RE } from "@plugins/config_v2/core";
import { walkJsoncFiles } from "./config-origin-gen";
import { writeGenerated } from "./write-generated";

/**
 * The origin a committed override is written against, relative to `config/`:
 * `<hier>/<name>.origin.jsonc` for the base override `<hier>/<name>.jsonc`,
 * and the same BASE origin for an app-scoped fork
 * `<hier>/@app/<id>/<name>.jsonc` (no scoped origin is ever committed).
 */
export function originRelOfOverride(overrideRel: string): string {
  const scoped = new RegExp(`(^|/)${APP_SCOPE_DIR}/[^/]+/([^/]+)$`);
  return overrideRel
    .replace(scoped, "$1$2")
    .replace(/\.jsonc$/, ".origin.jsonc");
}

/**
 * Give every committed override written without a `// @hash` header the hash
 * of the origin beside it — the header is the build's to write, never the
 * author's to transcribe.
 *
 * A hand-written override (an agent's new `config/<tree>/@app/<id>/<name>.jsonc`)
 * has no reason to know a content hash: it was written against the origin on
 * disk, which is exactly what the header records. The user layer has the same
 * rule for an unstamped override (`parseOverrideFile`, stamped by the registry
 * on first read).
 *
 * BUILD ONLY, and first: it runs before the build lists the tree and before
 * any reader parses a committed override strictly, against the origins as they
 * stand on disk — the ones the author saw, not the ones this build is about to
 * regenerate. Push's normalize never stamps: an override still hashless at
 * push (never built, or carried across a rebase onto a changed origin) is
 * refused by `config-origins-in-sync`, never acknowledged unseen.
 *
 * Only a MISSING header is written. A present one is the author's record of
 * which origin they reconciled against, and a stale one stays stale. A first
 * line that looks like a header but does not parse (`//@hash`, uppercase hex,
 * CRLF) throws: stamping over it would turn the author's — possibly stale —
 * hash into a comment. An override with no origin beside it is left alone:
 * the check names it.
 *
 * Returns the overrides stamped, relative to `config/`.
 */
export async function applyOverrideHashes(opts: {
  configDir: AppPath;
}): Promise<string[]> {
  const files: string[] = [];
  walkJsoncFiles(opts.configDir, opts.configDir, files);
  const stamped: string[] = [];
  for (const rel of files.sort()) {
    if (rel.endsWith(".origin.jsonc")) continue;
    const file = joinAppPath(opts.configDir, rel);
    const raw = readFileSync(file, "utf8");
    if (CONFIG_HASH_RE.test(raw)) continue;
    const firstLine = raw.slice(0, raw.indexOf("\n") + 1 || raw.length);
    if (/@hash/i.test(firstLine)) {
      throw new Error(
        `config/${rel}: its first line looks like a // @hash header but is not one (${JSON.stringify(firstLine.trimEnd())}). ` +
          "Write it as `// @hash <12 lowercase hex>` followed by a newline, or delete the line to have the build write the current origin's hash.",
      );
    }
    const originFile = joinAppPath(opts.configDir, originRelOfOverride(rel));
    if (!existsSync(originFile)) continue;
    const originHash = CONFIG_HASH_RE.exec(readFileSync(originFile, "utf8"));
    if (!originHash) {
      throw new Error(
        `applyOverrideHashes: config/${originRelOfOverride(rel)} carries no // @hash header — origins are written by the build, always with one.`,
      );
    }
    await writeGenerated({
      file,
      content: `// @hash ${originHash[1]!}\n${raw}`,
    });
    stamped.push(rel);
  }
  return stamped;
}
