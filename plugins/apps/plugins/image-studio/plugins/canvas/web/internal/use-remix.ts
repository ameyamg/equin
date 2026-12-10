import { useCallback } from "react";
import {
  EndpointError,
  getEndpointErrorMessage,
  useFetchEndpoint,
} from "@plugins/infra/plugins/endpoints/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import {
  createImageRequestEndpoint,
  type ImageRequestId,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  GenerationSettingsSchema,
  parseImageModelId,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import type { GeneratedImageRow } from "./types";
import { canvasPane } from "../panes";
import { useGenerationBlocked } from "./model-access";

/**
 * Remix, as a caller holds it: runnable, or blocked with why (generation
 * unavailable on this host, nothing connected, the models still loading) — a
 * caller cannot run it without first drawing the blocked arm.
 */
export type Remix =
  | { kind: "ready"; remix: (row: GeneratedImageRow) => Promise<void> }
  | { kind: "blocked"; message: string };

/**
 * Remix: the image's prompt, model and settings as a new request with no
 * conversation (D5) — it lands in the gallery like any prompt-bar request,
 * and its toast opens its canvas. A refusal (a misfit, the budget) is a toast
 * in the endpoint's words; anything else is thrown. Blocked while the Studio
 * cannot generate ({@link useGenerationBlocked}).
 */
export function useRemix(): Remix {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const openPane = useOpenPane();
  const blocked = useGenerationBlocked();
  const remix = useCallback(
    async (row: GeneratedImageRow) => {
      let requests: readonly { requestId: ImageRequestId }[];
      try {
        const sent = await fetchEndpoint(
          createImageRequestEndpoint,
          {},
          {
            body: {
              prompt: row.prompt,
              variants: [
                {
                  model: parseImageModelId(row.model),
                  settings: GenerationSettingsSchema.parse(row.settings),
                },
              ],
            },
          },
        );
        // Remix is offered only where generating is available
        // (`useGenerationBlocked`): a host that lost the computer since says
        // so in the toast, never a throw.
        if (sent.kind === "unavailable") {
          toast({
            type: "image-studio.remix-refused",
            category: "other",
            variant: "error",
            title: "Remix refused",
            description: sent.message,
          });
          return;
        }
        requests = sent.value.requests;
      } catch (err) {
        if (!(err instanceof EndpointError)) throw err;
        toast({
          type: "image-studio.remix-refused",
          category: "other",
          variant: "error",
          title: "Remix refused",
          description: getEndpointErrorMessage(err),
        });
        return;
      }
      const [only] = requests;
      if (only === undefined || requests.length !== 1)
        throw new Error(
          `Remix sent one variant and got ${requests.length} requests back`,
        );
      const requestId = only.requestId;
      toast({
        type: "image-studio.remixed",
        category: "confirmations",
        title: "Remixing",
        description: row.prompt,
        liveAction: {
          label: "Open",
          link: openPane.to(canvasPane, { requestId }, { mode: "root" }),
        },
      });
    },
    [fetchEndpoint, toast, openPane],
  );
  return blocked === null
    ? { kind: "ready", remix }
    : { kind: "blocked", message: blocked };
}
