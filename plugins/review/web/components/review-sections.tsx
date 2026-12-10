import { workspaceAllows } from "@plugins/conversations/plugins/workspace/core";
import { Review } from "../slots";
import type { ReviewProps } from "../source";
import { useReviewWorkspace } from "../use-review-workspace";

/**
 * The review's sections the conversation's workspace allows — `Review.Host`'s
 * chrome (`SectionStack` + `SectionItem`), each item gated on its `requires`.
 */
export function ReviewSections(props: ReviewProps) {
  const workspace = useReviewWorkspace(props.conversationId);
  return (
    <Review.SectionStack>
      <Review.Section.Render>
        {(item) =>
          workspaceAllows(workspace, item.requires) ? (
            <Review.SectionItem section={item} entityProps={props} />
          ) : null
        }
      </Review.Section.Render>
    </Review.SectionStack>
  );
}
