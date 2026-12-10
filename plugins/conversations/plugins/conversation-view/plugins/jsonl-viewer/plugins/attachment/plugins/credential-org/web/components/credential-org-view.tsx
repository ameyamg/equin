import { EventLine } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/web";
import type { AttachmentRendererProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/attachment/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";

const accountIcon = symbol("person");

/**
 * Which organization the session's credential belongs to. One fact, so a line.
 * Reads `organizationUuid` alone — never the payload whole — so whatever else
 * Claude Code may add to the attachment later is not drawn.
 */
export function CredentialOrgView({ event }: AttachmentRendererProps) {
  const { organizationUuid } = event.attachment as {
    organizationUuid?: unknown;
  };
  if (typeof organizationUuid !== "string") {
    throw new Error("credential_org attachment carries no `organizationUuid`");
  }
  return (
    <EventLine
      icon={<Icon icon={accountIcon} className="size-3.5" />}
      label="Signed-in organization"
    >
      <span className="truncate font-mono" title={organizationUuid}>
        {organizationUuid.slice(0, 8)}
      </span>
    </EventLine>
  );
}
