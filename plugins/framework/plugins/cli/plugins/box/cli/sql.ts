/** `./equin box sql '<sql>'` — see `./index.ts`. */
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import { deriveInstall } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import {
  INSPECT_SQL_PATH,
  SITE_SQL_PATH,
} from "@plugins/apps/plugins/deploy/plugins/box-access/core";
import type { BoxOptions } from "./index";
import { asCli, emit, parseTier, runOnBox } from "./internal/session";

const run: CliAction<[string], BoxOptions> = (sql, opts) =>
  asCli(async () => {
    const tier = parseTier(opts.tier, [1, 2]);
    return emit(
      await runOnBox({
        site: opts.site,
        tier,
        // The SQL travels on stdin, never in an argv. Tier 1: the one command
        // the inspect account may run as the run user (sudoers), as the
        // read-only role. Tier 2: as the run user, as the site's own role.
        command: (c) =>
          `sudo -n -u ${deriveInstall(c).runUser} ${tier === 1 ? INSPECT_SQL_PATH : SITE_SQL_PATH} ${c}`,
        stdin: sql,
      }),
      opts.out,
    );
  });

export default run;
