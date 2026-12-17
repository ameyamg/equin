import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";

const micIcon = symbol("mic");

/**
 * The `<voice-mode>` token as the user sees it in their message: a small
 * "Spoken" mark after their words. The note it carries is the agent's; its
 * wording is in Settings → Config → Voice mode.
 */
export function SpokenChip(_: {
  content: string;
  attrs: Record<string, string>;
}) {
  return (
    <Badge
      contentEditable={false}
      icon={
        <Icon
          icon={micIcon}
          className={cn("text-muted-foreground", rigidClass())}
        />
      }
      tooltip="Said in voice mode — the agent was told you are listening"
    >
      Spoken
    </Badge>
  );
}
