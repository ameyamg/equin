import { Markdown } from "@plugins/primitives/plugins/markdown/web";
import { useActiveDataSegments } from "./segment-active-data";
import { ActiveDataIdentityProvider } from "./identity-context";
import { ActiveDataVoiceContext } from "./voice";

type Who =
  | {
      /** An agent's message: its tags are its offers. */
      voice?: "agent";
      conversationId: string;
      /** The API message id, which identifies active-data blocks; null when unknown. */
      messageId: string | null;
    }
  | {
      /**
       * Text a person wrote (a sent message, a description, an answer): a tag
       * they wrote back is drawn by its `echo`, any other is its characters.
       */
      voice: "user";
    };

/**
 * Text addressed to or written by an agent, as markdown with its active-data
 * tags — THE read path for every message, prompt and description, so what the
 * user wrote and what the agent wrote are drawn by one renderer (and a token
 * by the same family the editor drew it with: `<Markdown>` claims them).
 *
 * An agent's block segment renders as its contributed component, the prose
 * between them as `Markdown` (whose enhancer draws the inline tags). A block is
 * bound to its identity (`conversationId`, `messageId`, its tag and which
 * occurrence of that tag it is), so a stateful one persists its state. With no
 * `messageId` the blocks still render, without an identity.
 *
 * `breaks` keeps the line breaks a person typed; `sourceOffset` stamps each
 * prose run with its offset in `text` plus this base (see `Markdown`).
 */
export function ActiveDataMarkdown({
  text,
  breaks,
  sourceOffset,
  growing,
  ...who
}: {
  text: string;
  breaks?: boolean;
  sourceOffset?: number;
  /** Text still being written, only ever appended to: see `Markdown`'s `growing`. */
  growing?: boolean;
} & Who) {
  const voice = who.voice ?? "agent";
  return (
    <ActiveDataVoiceContext.Provider value={voice}>
      <Segments
        text={text}
        breaks={breaks}
        sourceOffset={sourceOffset}
        growing={growing}
        who={who}
      />
    </ActiveDataVoiceContext.Provider>
  );
}

function Segments({
  text,
  breaks,
  sourceOffset,
  growing,
  who,
}: {
  text: string;
  breaks?: boolean;
  sourceOffset?: number;
  growing?: boolean;
  who: Who;
}) {
  const segments = useActiveDataSegments(text);
  const counts = new Map<string, number>();
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.type === "markdown") {
          return (
            <Markdown
              key={i}
              breaks={breaks}
              growing={growing}
              sourceOffset={
                sourceOffset === undefined
                  ? undefined
                  : sourceOffset + seg.start
              }
            >
              {seg.text}
            </Markdown>
          );
        }
        if (seg.type === "echo") {
          return (
            <seg.component
              key={i}
              content={seg.content}
              attrs={seg.attrs}
              form="block"
            />
          );
        }
        const idx = counts.get(seg.tag) ?? 0;
        counts.set(seg.tag, idx + 1);
        const block = <seg.component content={seg.content} attrs={seg.attrs} />;
        if (who.voice === "user" || !who.messageId)
          return <span key={i}>{block}</span>;
        return (
          <ActiveDataIdentityProvider
            key={i}
            conversationId={who.conversationId}
            messageId={who.messageId}
            tag={seg.tag}
            occurrenceIndex={idx}
          >
            {block}
          </ActiveDataIdentityProvider>
        );
      })}
    </>
  );
}
