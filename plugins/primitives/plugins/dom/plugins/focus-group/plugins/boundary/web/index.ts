import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  FocusBoundary,
  useFocusScope,
  type FocusScope,
} from "./internal/focus-boundary";
export { createPortal } from "./internal/create-portal";

export default {
  description:
    "Every portal is a focus scope: <FocusBoundary> makes its content a focus scope of its own, so a FocusGroup inside never joins one outside it (React context crosses portals: a popover opened from a gallery card joined the gallery's arrow-key walk), and createPortal — the only one the repo may call — is react-dom's with its content in one. Its lint (focus-scope/portal-is-a-focus-scope) refuses react-dom's createPortal anywhere else and a base-ui <X.Portal> whose child is not a <FocusBoundary>, so no portalled surface (sheet, window, overlay, menu) can join the page's walk. focus-group reads useFocusScope(). Sits below ui-kit, importing only react and react-dom.",
  contributions: [],
} satisfies PluginDefinition;
