import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { usePaneStore } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";

const arrowBackIcon = symbol("arrow-back");

/** ← Gallery: the canvas header's way back — the empty route, the gallery. */
export function BackToGallery() {
  const store = usePaneStore();
  return (
    <IconButton
      icon={arrowBackIcon}
      label="Back to gallery (Esc)"
      onClick={() => store.clearRoute()}
    />
  );
}
