import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { generateImageTool } from "./internal/tool";

export { GENERATE_IMAGE_TOOL, generateImageTool } from "./internal/tool";

export default {
  description:
    "Image records, desktop half: the generate_image MCP tool — makes a request from this conversation (the origin rule: studio when the conversation already holds a Studio request, else agent) and waits on its run (Mcp.runTool: the request's image-gen.run, a detached child — answered with the request id at once when the backend is swapped out, and joined, never run twice, when called again with it), then answers one image block per image (a copy of at most 1280 px, made with sharp through host-fs/image) plus a JSON summary of each image's id, attachment URL and file on disk. References may be img-… ids, attachment uuids or image files the agent can read. Its description lists the catalog's models with their prices, the default, and the month's spend.",
  register: [generateImageTool],
} satisfies MachinePluginDefinition;
