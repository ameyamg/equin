import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  documentColorScheme,
  withDocumentColorScheme,
} from "./internal/document-scheme";

export default {
  description:
    "The `?color-scheme=light|dark` document flag: documentColorScheme() reads it once at boot (the pane router drops every query on its first write) — a page opened with it shows the desktop and every app in that scheme (but an app that draws one scheme only, defineApp({ colorMode: { only } })) for that page only, no colour-mode setting written, so a capture can check either scheme. withDocumentColorScheme(path) carries it into a frame's URL.",
  contributions: [],
} satisfies PluginDefinition;
