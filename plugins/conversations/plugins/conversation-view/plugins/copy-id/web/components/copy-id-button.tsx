import type { ReactElement } from "react";
import { conversationPane } from "@plugins/conversations/plugins/conversation-view/web";
import { CopyButton } from "@plugins/primitives/plugins/copy-to-clipboard/web";
import { hoverRevealTargetInAnchor } from "@plugins/primitives/plugins/hover-reveal/web";

/**
 * Copies the conversation's id. Shown only while the header row is hovered
 * (or the button is focused), like the unpinned pin beside it.
 */
export function CopyIdButton(): ReactElement {
  const { convId } = conversationPane.useParams();
  return (
    <CopyButton
      text={convId}
      tooltip={`Copy id ${convId}`}
      className={hoverRevealTargetInAnchor}
    />
  );
}
