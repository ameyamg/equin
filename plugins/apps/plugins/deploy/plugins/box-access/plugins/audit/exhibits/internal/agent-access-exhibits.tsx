import {
  isolatedExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";
import { AgentAccessAuditList } from "../../web";
import { parseAuditJournal } from "../../core";

const b64 = (s: string): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)));

let seq = 0;
/** One journal line as journalctl -o json writes it. */
function line(fields: Record<string, string>, atMs: number): string {
  seq++;
  return JSON.stringify({
    __CURSOR: `s=fixture;i=${seq}`,
    __REALTIME_TIMESTAMP: String(atMs * 1000),
    _BOOT_ID: "boot",
    ...fields,
  });
}

const T0 = Date.UTC(2026, 11, 8, 9, 0);
const min = (n: number): number => T0 + n * 60_000;
const SQL_CMD =
  "sudo -n -u svc-website /usr/local/lib/equin/site-sql website <<'SQL'\nSELECT count(*) FROM site_reports;\nSQL";

/**
 * A read of a box holding tier-1 commands and two windows (a site window with
 * a restart and a query, a root window), a refusal, and one end written by
 * another account — the journal lines a box answers, run through the real
 * parser.
 */
const FIXTURE = [
  "@@equin-inspect-uid 995",
  "@@equin-inspect-run-uids 990 ",
  "@@equin-site-uids website:980 ",
  ...[
    line(
      {
        SYSLOG_IDENTIFIER: "equin-inspect",
        INSPECT_PHASE: "start",
        INSPECT_RUN: "r1",
        INSPECT_CONVERSATION: "conv-1796739360-2px5m4",
        INSPECT_COMMAND_SHA256: "a",
        INSPECT_COMMAND_B64: b64("journalctl -u equin@website -n 200"),
        _UID: "995",
      },
      min(0),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-inspect",
        INSPECT_PHASE: "end",
        INSPECT_RUN: "r1",
        INSPECT_CONVERSATION: "conv-1796739360-2px5m4",
        INSPECT_COMMAND_SHA256: "a",
        INSPECT_EXIT: "0",
        INSPECT_DURATION_MS: "412",
        INSPECT_STDOUT_BYTES: "18342",
        _UID: "995",
      },
      min(0.1),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "command",
        WINDOW_RUN: "w1",
        WINDOW_GRANT: "pgr-1796740000-k2m9xq",
        WINDOW_TIER: "2",
        WINDOW_SITE: "website",
        WINDOW_CONVERSATION: "conv-1796739360-2px5m4",
        WINDOW_COMMAND_SHA256: "b",
        WINDOW_COMMAND_B64: b64(SQL_CMD),
        _UID: "0",
      },
      min(5),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "sql",
        WINDOW_RUN: "w1",
        WINDOW_COMPOSITION: "website",
        WINDOW_SQL_SHA256: "c",
        WINDOW_SQL_B64: b64("SELECT count(*) FROM site_reports;"),
        _UID: "990",
      },
      min(5.01),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "end",
        WINDOW_RUN: "w1",
        WINDOW_GRANT: "pgr-1796740000-k2m9xq",
        WINDOW_CONVERSATION: "conv-1796739360-2px5m4",
        WINDOW_COMMAND_SHA256: "b",
        WINDOW_TIER: "2",
        WINDOW_SITE: "website",
        WINDOW_EXIT: "0",
        WINDOW_DURATION_MS: "220",
        WINDOW_STDOUT_BYTES: "9",
        _UID: "980",
      },
      min(5.02),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "command",
        WINDOW_RUN: "w2",
        WINDOW_GRANT: "pgr-1796740000-k2m9xq",
        WINDOW_TIER: "2",
        WINDOW_SITE: "website",
        WINDOW_CONVERSATION: "conv-1796739360-2px5m4",
        WINDOW_COMMAND_SHA256: "d",
        WINDOW_COMMAND_B64: b64("sudo -n systemctl restart equin@website"),
        _UID: "0",
      },
      min(7),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "end",
        WINDOW_RUN: "w2",
        WINDOW_GRANT: "pgr-1796740000-k2m9xq",
        WINDOW_CONVERSATION: "conv-1796739360-2px5m4",
        WINDOW_COMMAND_SHA256: "d",
        WINDOW_TIER: "2",
        WINDOW_SITE: "website",
        WINDOW_EXIT: "0",
        WINDOW_DURATION_MS: "3120",
        WINDOW_STDOUT_BYTES: "0",
        _UID: "980",
      },
      min(7.1),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "refused",
        WINDOW_RUN: "w3",
        WINDOW_GRANT: "pgr-1796740000-k2m9xq",
        WINDOW_TIER: "2",
        WINDOW_SITE: "website",
        WINDOW_CONVERSATION: "conv-1796739360-2px5m4",
        WINDOW_REASON:
          "the window pgr-1796740000-k2m9xq is closed (closed by main)",
        _UID: "0",
      },
      min(20),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "command",
        WINDOW_RUN: "w4",
        WINDOW_GRANT: "pgr-1796741111-p7c3dd",
        WINDOW_TIER: "3",
        WINDOW_SITE: "website",
        WINDOW_CONVERSATION: "conv-1796741000-ab12cd",
        WINDOW_COMMAND_SHA256: "e",
        WINDOW_COMMAND_B64: b64("df -h / && du -sh /var/log/journal"),
        _UID: "0",
      },
      min(30),
    ),
    line(
      {
        SYSLOG_IDENTIFIER: "equin-window",
        WINDOW_EVENT: "end",
        WINDOW_RUN: "w4",
        WINDOW_GRANT: "pgr-1796741111-p7c3dd",
        WINDOW_CONVERSATION: "conv-1796741000-ab12cd",
        WINDOW_COMMAND_SHA256: "e",
        WINDOW_TIER: "3",
        WINDOW_SITE: "website",
        WINDOW_EXIT: "0",
        WINDOW_DURATION_MS: "95",
        WINDOW_STDOUT_BYTES: "512",
        _UID: "1000",
      },
      min(30.1),
    ),
  ].reverse(),
].join("\n");

function Fixture() {
  const parsed = parseAuditJournal(FIXTURE);
  return (
    <AgentAccessAuditList
      audit={{
        kind: "read",
        serverName: "equin-prod-1",
        readAtMs: min(31),
        commands: parsed.commands,
        windowFull: false,
        skippedEntries: parsed.skippedEntries,
        oldestAtMs: parsed.oldestAtMs,
      }}
    />
  );
}

export const agentAccessExhibits: Exhibit[] = [
  isolatedExhibit({
    id: "box-access/agent-access-windows",
    label: "Agent access — tier 1 and window commands",
    widths: [1200],
    render: () => <Fixture />,
  }),
];
