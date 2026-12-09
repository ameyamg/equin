import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  readGenerateImageAnswer,
  type GenerateImageAnswer,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { AssetThumbnail } from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import {
  attachmentUrl,
  isAttachmentUrl,
} from "@plugins/primitives/plugins/text-editor/plugins/paste-images/core";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";

/** `generate_image`'s input, as its card draws it. */
export const GenerateImageInputSchema = z.looseObject({
  prompt: z.string(),
  model: z.string().optional(),
  size: z.string().optional(),
  quality: z.string().optional(),
  count: z.number().optional(),
  transparent: z.boolean().optional(),
  references: z.array(z.string()).optional(),
});
type GenerateImageInput = z.infer<typeof GenerateImageInputSchema>;

/** What the card draws while the call is written: the prompt as it grows. */
export const GenerateImagePartialInputSchema =
  GenerateImageInputSchema.partial();

function usd(n: number): string {
  return `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
}

/** The model's own name: `google/gemini-nano-banana-3` → `gemini-nano-banana-3`. */
function modelName(id: string): string {
  return id.slice(id.indexOf("/") + 1);
}

function noteOf(
  answer: GenerateImageAnswer | undefined,
  model: string | undefined,
): string | undefined {
  const parts: string[] = [];
  const shown = answer?.model ?? model;
  if (shown) parts.push(modelName(shown));
  if (answer) {
    if (answer.images.length !== 1)
      parts.push(`${answer.images.length} images`);
    if (answer.notMade?.length) parts.push(`${answer.notMade.length} not made`);
    if (answer.costUsd !== null) parts.push(usd(answer.costUsd));
  }
  return parts.length ? `· ${parts.join(" · ")}` : undefined;
}

function Images({ answer }: { answer: GenerateImageAnswer }) {
  return (
    <Cluster gap="sm" align="start">
      {answer.images.map((image) => {
        const attachment = isAttachmentUrl(image.attachment);
        if (attachment === null) {
          throw new Error(
            `generate_image: ${image.attachment} is not an attachment url`,
          );
        }
        return (
          <AssetThumbnail
            key={image.id}
            asset={attachmentUrl(attachment)}
            image={{
              name: image.id,
              sourceLabel: "Generated",
              width: image.width,
              height: image.height,
            }}
          />
        );
      })}
    </Cluster>
  );
}

function Detail({ label, children }: { label: string; children: string }) {
  return (
    <Text as="p" variant="caption" className="whitespace-pre-wrap">
      <Text as="span" variant="caption" tone="muted">
        {label}:{" "}
      </Text>
      {children}
    </Text>
  );
}

export function GenerateImageView({
  event,
  input,
}: ToolViewProps<Partial<GenerateImageInput>>) {
  const result = event.result;
  const failed = result?.isError === true;
  const read =
    result && !failed ? readGenerateImageAnswer(result.content) : undefined;
  const answer = read?.kind === "made" ? read.answer : undefined;
  return (
    <ToolCallCard
      event={event}
      summary={input.prompt}
      note={noteOf(answer, input.model)}
      defaultOpen={failed}
      footer={answer && answer.images.length > 0 && <Images answer={answer} />}
    >
      <Stack gap="xs">
        {input.prompt !== undefined && (
          <Text as="p" variant="caption" className="whitespace-pre-wrap">
            {input.prompt}
          </Text>
        )}
        {failed && (
          <Text
            as="p"
            variant="caption"
            className="text-destructive whitespace-pre-wrap"
          >
            {result.content}
          </Text>
        )}
        {read?.kind === "text" && (
          <Text
            as="p"
            variant="caption"
            tone="muted"
            className="whitespace-pre-wrap"
          >
            {read.text}
          </Text>
        )}
        {input.references && input.references.length > 0 && (
          <Detail label="References">{input.references.join(", ")}</Detail>
        )}
        {answer && (
          <>
            {answer.images.flatMap((image) =>
              image.revisedPrompt === undefined
                ? []
                : [
                    <Detail key={image.id} label={`Revised (${image.id})`}>
                      {image.revisedPrompt}
                    </Detail>,
                  ],
            )}
            {answer.notMade?.map((f) => (
              <Text
                key={f.id}
                as="p"
                variant="caption"
                className="text-destructive whitespace-pre-wrap"
              >
                {f.id} not made: {f.reason}
              </Text>
            ))}
            <Detail label="Model">{answer.model}</Detail>
            <Detail label="Settings">
              {[
                answer.settings.size,
                answer.settings.quality ?? undefined,
                answer.settings.transparent ? "transparent" : undefined,
              ]
                .filter((s) => s !== undefined)
                .join(" · ")}
            </Detail>
            <Detail label="Spent this month">
              {usd(answer.monthSpendUsd)}
            </Detail>
          </>
        )}
      </Stack>
    </ToolCallCard>
  );
}
