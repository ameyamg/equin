import { useEffect, useState } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { AgentProse } from "../../web/components/agent-prose";

/** One section of an agent's report: prose, a list, inline ids and paths, a fence, a table. */
function section(n: number): string {
  return `## Step ${n}: what the loader does

The loader for \`conversations.partial-message\` reads the held message from memory, so step ${n} costs nothing on the server. The page is another matter: see \`plugins/network/plugins/live/plugins/live-state/web/notifications-client.ts\` and task-1795649511-8qfow7.

- It applies the patch onto the **wire value** it holds, copy-on-write.
- It decodes the whole value again, which is *linear* in its length.
- Every block the reply holds is drawn, and [the docs](https://example.com/docs/${n}) say why.

\`\`\`ts
export function step${n}(text: string): number {
  // A comment the highlighter colours.
  return text.split("\\n").filter((line) => line.length > ${n}).length;
}
\`\`\`

| Phase | Before | After |
|---|---|---|
| server | ${n} ms | ${n} ms |
| browser | ${n * 3} ms | ${n} ms |

`;
}

/** About 16 KB: the size of the long replies and tool inputs agents stream. */
const REPLY = Array.from({ length: 16 }, (_, i) => section(i + 1)).join("");
/** A push every 110 ms (≈ 9/s, the rate main saw), ≈ 330 characters a second. */
const EVERY_MS = 110;
const CHUNK = 36;

/**
 * A long agent reply streamed into `AgentProse` (`streaming`) a chunk at a
 * time, at the rate the partial-message value pushes — so a page profile
 * shows what drawing each chunk costs as the reply grows. Restart streams
 * it again from the start; `data-stream-state` reads `streaming` / `done`.
 */
export default function StreamingReplyExhibit() {
  const [run, setRun] = useState(0);
  // Keyed by run: Restart mounts a fresh stream from nothing.
  return <StreamedReply key={run} run={run} restart={() => setRun(run + 1)} />;
}

function StreamedReply({ run, restart }: { run: number; restart: () => void }) {
  const [length, setLength] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setLength((n) => {
        const next = Math.min(REPLY.length, n + CHUNK);
        if (next === REPLY.length) clearInterval(timer);
        return next;
      });
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, []);
  const done = length === REPLY.length;
  return (
    <Stack gap="sm" data-stream-state={done ? "done" : "streaming"}>
      <Stack direction="row" gap="sm" align="center">
        <Button onClick={restart}>Restart</Button>
        <Text variant="caption" tone="muted">
          {length} / {REPLY.length} characters
        </Text>
      </Stack>
      <AgentProse
        text={REPLY.slice(0, length)}
        conversationId="exhibit"
        messageId={`msg-exhibit-${run}`}
        streaming={!done}
      />
    </Stack>
  );
}
