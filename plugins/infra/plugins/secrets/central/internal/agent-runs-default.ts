// The central process's one agent-run table: run dirs under
// `services/secret-agents`, the audit in `logs/secret-agents/agent-runs.jsonl`.
import { defineFileSink } from "@plugins/infra/plugins/file-sink/core";
import { createAgentRuns } from "./agent-runs";
import { secretAgentAuditDir, secretAgentRunsDir } from "./paths";

const auditSink = defineFileSink({
  id: "secret-agent-runs",
  description:
    "Audit of the ssh-agent runs central opened for sealed SSH keys: one line per open (caller namespace claim, purpose, namespace, key, expiry) and per end (closed / expired / swept). Never a value.",
  path: () => secretAgentAuditDir.file("agent-runs.jsonl"),
  maxBytes: 8 * 1024 * 1024,
  keep: 2,
});

export const agentRuns = createAgentRuns({
  root: () => secretAgentRunsDir.ensure(),
  audit: (line) => auditSink.append(JSON.stringify(line)),
});
