import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  GenerateImageInputSchema,
  GenerateImagePartialInputSchema,
  GenerateImageView,
} from "./components/generate-image-view";

export default {
  description:
    "Renders generate_image MCP tool calls: the prompt in the row with the model and the cost, the generated images as thumbnails under it (opening the shared image viewer, stepping with the transcript's other images), and inside the full prompt, any revised prompt, the settings, the images not made and the month's spend. A refusal (budget, safety block, a failed request) turns the card to its error tone and shows the tool's reason.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: /__generate_image$/,
      icon: symbol("image"),
      input: GenerateImageInputSchema,
      partialInput: GenerateImagePartialInputSchema,
      component: GenerateImageView,
    }),
  ],
} satisfies PluginDefinition;
