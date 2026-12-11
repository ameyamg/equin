import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { resolve } from "node:path";
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import { runExec } from "@plugins/framework/plugins/server-core/cli";
import { checkoutNamespace } from "@plugins/infra/plugins/paths/core";
import { getWorktreeRoot } from "@plugins/infra/plugins/spawn/core";
import { ImportFileSchema } from "../../core";

const run: CliAction<[string], Record<string, never>> = async (file) => {
  const path = resolve(file);
  const parsed = ImportFileSchema.parse(
    JSON.parse(await readFile(path, "utf8")),
  );
  const namespace = await checkoutNamespace(await getWorktreeRoot());
  // The server code loads only once the boot has declared the namespace.
  return runExec(namespace, async () => {
    const { importSongs, jukeboxTagTreeServed } = await import("../../server");
    const result = await importSongs(jukeboxTagTreeServed, parsed);
    console.log(
      `${path}: ${result.added} songs added, ${result.skipped} already in the library; ${result.tagPaths} tag paths, ${result.artists} artists on the added songs.`,
    );
  });
};

export default run;
