/**
 * `./equin box run|sql` — look at a deployed site's box (its server) as the
 * agents' read-only account, `equin-inspect` (apps/deploy/box-access): logs,
 * files, processes, config, and the database through a read-only role. Any
 * command; the account's permissions are what refuse a change, and the box
 * records every command in journald. Never the deploy key.
 *
 * Design: `research/2026-11-25-global-box-investigation-access.md`.
 */
import { defineCliCommand } from "@plugins/framework/plugins/cli/core";

export interface BoxOptions {
  site?: string;
  out?: string;
  tier?: string;
}

const siteOption = {
  flags: "--site <composition>",
  description:
    "The deployed site (its composition, e.g. website). Default: the only deployment with a hostname.",
};
const outOption = {
  flags: "--out <file>",
  description:
    "Write stdout to this file instead (put it in your scratch dir) — for log windows and table dumps.",
};

const tierOption = {
  flags: "--tier <n>",
  description:
    "1 (default): read-only as equin-inspect. 2: as the site's equin-site-<site> (sudo -u svc-<site>, restart the site's unit). 3: as root. Tiers 2 and 3 run only inside a window the user opened: ask with the MCP tool request_box_window.",
};

export default defineCliCommand({
  name: "box",
  description:
    "Investigate a deployed site's server read-only (as equin-inspect): any shell command, or SQL as a read-only role. Audited on the box. --tier 2|3 changes it, inside a window the user opened (request_box_window).",
  subcommands: [
    defineCliCommand<[string], BoxOptions>({
      name: "run",
      description:
        "Run one shell command on the site's box as equin-inspect: reads journald (journalctl -u equin@<site> -u caddy), /var/log, the edge access log, the app's logs, /proc, /etc, the releases. Writes, restarts, secrets and the network are refused by the box.",
      arguments: [
        {
          name: "<command>",
          description: "The shell command, as ONE quoted argument",
        },
      ],
      options: [siteOption, outOption, tierOption],
      run: () => import("./run"),
    }),
    defineCliCommand<[string], BoxOptions>({
      name: "sql",
      description:
        "Run SQL on the site's database as the read-only role equin_inspect (every table readable; writes refused; 30 s statement timeout). Plain SQL only: a backslash (psql meta-command) is refused.",
      arguments: [
        {
          name: "<sql>",
          description: "The SQL, as ONE quoted argument",
        },
      ],
      options: [
        siteOption,
        outOption,
        {
          flags: "--tier <n>",
          description:
            "1 (default): the read-only role. 2: the site's own role (writes land), inside a tier-2 window from request_box_window.",
        },
      ],
      run: () => import("./sql"),
    }),
  ],
});
