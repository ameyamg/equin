import { linkProps } from "@plugins/primitives/plugins/link-gesture/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { conversationPane } from "@plugins/conversations/plugins/conversation-view/web";
import { convReviewPane } from "../panes";
import { Review } from "../slots";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { workspaceAllows } from "@plugins/conversations/plugins/workspace/core";
import { useReviewWorkspace } from "../use-review-workspace";

const differenceIcon = symbol("difference");

export function ReviewButton() {
  const { convId } = conversationPane.useParams();
  const { isOpen, toggle } = convReviewPane.useToggle({ conv: convId });
  const workspace = useReviewWorkspace(convId);
  const sections = Review.Section.useContributions().filter((s) =>
    workspaceAllows(workspace, s.requires),
  );

  return (
    <Button
      variant={isOpen ? "secondary" : "ghost"}
      tooltip="Review"
      aria-label="Review"
      aria-pressed={isOpen}
      {...linkProps(toggle)}
      className="gap-xs"
    >
      <Icon icon={differenceIcon} />
      {sections.map((s) => {
        const S = s.summary;
        return S ? (
          <S key={s.id} conversationId={convId} source={{ kind: "working" }} />
        ) : null;
      })}
    </Button>
  );
}
