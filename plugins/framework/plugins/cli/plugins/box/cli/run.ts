/** `./equin box run '<command>'` — see `./index.ts`. */
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import type { BoxOptions } from "./index";
import { asCli, emit, parseTier, runOnBox } from "./internal/session";

const run: CliAction<[string], BoxOptions> = (command, opts) =>
  asCli(async () =>
    emit(
      await runOnBox({
        site: opts.site,
        server: opts.server,
        tier: parseTier(opts.tier, [1, 2, 3]),
        command: () => command,
      }),
      opts.out,
    ),
  );

export default run;
