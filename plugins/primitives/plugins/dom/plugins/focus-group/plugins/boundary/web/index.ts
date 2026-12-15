import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  FocusBoundary,
  useFocusScope,
  type FocusScope,
} from "./internal/focus-boundary";

export default {
  description:
    "React-only leaf: <FocusBoundary> makes its content a focus scope of its own, so a FocusGroup inside never joins one outside it (React context crosses portals: a popover opened from a gallery card joined the gallery's arrow-key walk). ui-kit's OverlayPanel wraps every floating surface in one; focus-group reads useFocusScope(). Sits below ui-kit, importing only react.",
  contributions: [],
} satisfies PluginDefinition;
