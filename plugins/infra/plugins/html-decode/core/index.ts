export type { AttributeSource } from "./internal/decode";
export { decodeHtmlText, readHtmlAttr } from "./internal/decode";
export type {
  HtmlEdit,
  ScanHandlers,
  ScannedElement,
  StartTagEditor,
  StartTagRewriter,
} from "./internal/scan";
export {
  replaceElementText,
  rewriteStartTag,
  rewriteStartTags,
  scanHtml,
} from "./internal/scan";
export { linkifyBareUrls } from "./internal/linkify";
export type { VisibleTextOptions } from "./internal/visible-text";
export { htmlVisibleText } from "./internal/visible-text";
