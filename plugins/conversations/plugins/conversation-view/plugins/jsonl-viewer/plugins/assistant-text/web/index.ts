import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { JsonlViewer } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/web";
import { JsonlRowActions } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/row-actions/web";
import {
  InlineChip,
  inlineChip,
} from "@plugins/primitives/plugins/text-editor/plugins/inline-chip/web";
import { AssistantTextRow } from "./components/assistant-text-row";
import { CutMarkChip } from "./components/cut-mark-chip";
import { CUT_MARK_RE } from "./internal/cut-mark";
import { CopyAssistantTextAction } from "./components/copy-text-action";
import { MarkdownToggleAction } from "./components/markdown-toggle-action";

export { AgentProse } from "./components/agent-prose";
export type { AgentProseProps } from "./components/agent-prose";
export { setReadAloud } from "./internal/read-aloud";
export type { ReadAloudMark, ReadAloudSeek } from "./internal/read-aloud";

export default {
  description:
    "Renders assistant text events in the JSONL viewer, with optional markdown rendering; a text block the agent is still writing (a jsonl-viewer streaming stand-in) is revealed at a steady pace with a soft fading edge rather than in the bursts it arrives in. A reply read aloud by voice mode is painted from its setReadAloud marks: the words not said yet faint, 'Not read aloud' under a rest that will never be said, or — where the user cut in — a 'heard to here' chip at the point, the rest faint; while a reply is read, a click on its words (not a link, control, chip or code, nor a drag that selects) moves the voice to the sentence clicked (the mark's seek). Exports AgentProse — the agent's words (markdown with active-data, steadily revealed while still written) as every surface shows them: the transcript row and an agent thread's answer.",
  contributions: [
    JsonlViewer.EventRenderer({
      match: "assistant-text",
      component: AssistantTextRow,
      // Its stand-in already drew the reply as it was written.
      landsShown: true,
    }),
    JsonlRowActions.Item({
      id: "markdown-toggle",
      component: MarkdownToggleAction,
    }),
    JsonlRowActions.Item({
      id: "copy-assistant-text",
      component: CopyAssistantTextAction,
    }),
    // The "heard to here" mark the prose inserts where the user cut in on a
    // reply read aloud: drawn text only, never in what the agent wrote.
    InlineChip.Tag(
      inlineChip({
        id: "read-aloud-cut",
        pattern: CUT_MARK_RE,
        surfaces: ["transcript"],
        modelText: "self-describing",
        component: CutMarkChip,
      }),
    ),
  ],
} satisfies PluginDefinition;
