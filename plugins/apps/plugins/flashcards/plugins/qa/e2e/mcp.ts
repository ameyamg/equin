// The build's MCP endpoint, called as an agent would: the flashcards tools
// (read, write, import) on this checkout's deploy, never main's.
import { agentFetch } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";

/** Call one MCP tool under `conversation` and answer its text; a tool error throws. */
export async function callTool(
  conversation: string,
  name: string,
  args: unknown,
): Promise<string> {
  const res = await agentFetch(`/api/mcp/${conversation}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`MCP ${name}: HTTP ${res.status} — ${raw}`);
  // Plain JSON, or SSE: comments, notices (tools/list_changed), then the
  // message answering this call's id.
  const messages = raw.trimStart().startsWith("{")
    ? [raw]
    : raw
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice("data:".length).trim());
  const body = messages
    .map(
      (m) =>
        JSON.parse(m) as {
          id?: number;
          error?: { message?: string };
          result?: { content?: { text?: string }[] };
        },
    )
    .find((m) => m.id === 1);
  if (body === undefined) throw new Error(`MCP ${name}: no answer — ${raw}`);
  if (body.error) throw new Error(`MCP ${name}: ${body.error.message}`);
  const text = body.result?.content?.[0]?.text;
  if (text === undefined) throw new Error(`MCP ${name}: no text — ${raw}`);
  return text;
}
