import { useEffect, useRef, type ReactElement } from "react";
import type { NodeId } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { GENERATE_COUNT, generateMoreEndpoint } from "../../core";
import type { GenerationRow } from "../internal/reads";
import "./generate-more.css";

const sparkIcon = symbol("auto-awesome");

/**
 * "10 more" on a lesson row (the prototype's `.gen`): shown on the row's
 * hover; while the lesson's cards are being written it reads "writing…" and
 * stays shown; a failed generation stays shown as "Retry", its reason the
 * button's title and a toast when this page saw it fail. The new cards
 * arrive in the lesson live, as any write does. Where writing is
 * unavailable (a host without the computer: the website's demo) it is drawn
 * disabled, its tooltip saying why.
 */
export function GenerateMore({
  nodeId,
  what,
  generation,
}: {
  nodeId: NodeId;
  /** What the kind writes ("sentences"). */
  what: string;
  /** The lesson's last generation; null when it never had one. */
  generation: GenerationRow | null;
}): ReactElement {
  const start = useEndpointMutation(generateMoreEndpoint);
  const toast = useToast();
  const state = generation?.state ?? null;
  const message = generation?.message ?? null;
  // A failure this page watched happen is said, not only left on the button.
  const seen = useRef(state);
  useEffect(() => {
    if (seen.current === "running" && state === "failed")
      toast({
        type: "flashcards-generate-failed",
        category: "other",
        variant: "error",
        title: `No ${what} written`,
        description: message ?? "",
      });
    seen.current = state;
  }, [state, message, what, toast]);

  // Not disabled while running (a disabled button fades): a press then
  // answers `running` and starts nothing.
  const running = state === "running";
  if (start.kind === "unavailable")
    return (
      <Button
        variant="outline"
        className="fc-gen"
        tooltip={start.message}
        aria-label={start.message}
        disabled
      >
        <Icon icon={sparkIcon} className="fc-gen-icon" />
        {`${GENERATE_COUNT} more`}
      </Button>
    );
  const title = running
    ? `Writing ${GENERATE_COUNT} more ${what}…`
    : state === "failed"
      ? `Failed: ${message ?? "no reason given"} — press to try again`
      : state === "done" && generation !== null
        ? `Last time: ${generation.added} added, ${generation.refused} refused.${message === null ? "" : ` ${message}`} Press to write ${GENERATE_COUNT} more.`
        : `Write ${GENERATE_COUNT} more ${what} for this lesson, using words you already know`;
  return (
    <Button
      variant="outline"
      className="fc-gen"
      data-state={state ?? undefined}
      tooltip={title}
      aria-label={title}
      onClick={() => start.mutateAsync({ params: { nodeId } })}
    >
      <Icon icon={sparkIcon} className="fc-gen-icon" />
      {running
        ? "writing…"
        : state === "failed"
          ? "Retry"
          : `${GENERATE_COUNT} more`}
    </Button>
  );
}
