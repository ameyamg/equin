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

/**
 * Remix: the image's prompt, model and settings as a new request with no
 * conversation (D5) — it lands in the gallery like any prompt-bar request,
 * and its toast opens its canvas. A refusal (a misfit, the budget) is a toast
 * in the endpoint's words; anything else is thrown.
 */
export function useRemix(): (row: GeneratedImageRow) => Promise<void> {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const openPane = useOpenPane();
  return useCallback(
    async (row: GeneratedImageRow) => {
      let requests: readonly { requestId: ImageRequestId }[];
      try {
        ({ requests } = await fetchEndpoint(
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
        ));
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
}
