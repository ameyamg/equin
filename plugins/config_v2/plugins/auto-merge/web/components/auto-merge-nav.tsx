import { useMemo, type ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  ResourceErrorInline,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  useShowConfigNavView,
  type ConfigNavFieldRead,
} from "@plugins/config_v2/plugins/settings/web";
import { useAudience } from "@plugins/audience/web";
import { reachesAudience } from "@plugins/audience/core";
import { DeveloperMark } from "@plugins/audience/plugins/developer-mark/web";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  autoMergeReview,
  configAutoMerges,
  type AutoMergeReview,
} from "../../core";

/** The authored nav view listing the auto-merged configs nobody reviewed yet (`config_v2.settings.nav`). */
export const AUTO_MERGED_VIEW = "auto-merged";

const mergeIcon = symbol("merge");

function useAutoMergeReview(): ResourceResult<AutoMergeReview> {
  const merges = useLive(configAutoMerges);
  return useMemo(() => mapResource(merges, autoMergeReview), [merges]);
}

/**
 * Reads the nav's `autoMerged` field (`ConfigNavSlots.Field`): the configs
 * whose merge in force nobody reviewed yet — what the `auto-merged` view lists.
 */
export function AutoMergedNavField({
  children,
}: {
  children: (read: ConfigNavFieldRead) => ReactNode;
}) {
  const review = useAutoMergeReview();
  return children(
    useMemo(() => mapResource(review, (r) => r.unreviewed), [review]),
  );
}

/**
 * Reads the nav's `autoMergeReviewed` field: the configs whose merges in force
 * were all reviewed — what the `auto-merge-reviewed` view lists.
 */
export function AutoMergeReviewedNavField({
  children,
}: {
  children: (read: ConfigNavFieldRead) => ReactNode;
}) {
  const review = useAutoMergeReview();
  return children(
    useMemo(() => mapResource(review, (r) => r.reviewed), [review]),
  );
}

/**
 * Pinned above the config nav, for a developer: how many configs the updates
 * merged automatically that nobody reviewed yet, and Review — the nav's
 * Auto-merged view. Nothing for anyone else, nothing when every merge is
 * reviewed, nothing while either read is not known yet.
 */
export function AutoMergeNavNotice() {
  const audience = useAudience();
  const review = useAutoMergeReview();
  const showView = useShowConfigNavView();
  if (audience.status === "loading" || review.status === "loading") return null;
  if (audience.status === "error") throw audience.error;
  if (!reachesAudience("developer", audience.data)) return null;
  if (review.status === "error")
    return (
      <ResourceErrorInline
        variant="inline"
        subject="the automatic config merges"
        error={review.error}
        refetch={review.refetch}
      />
    );
  const count = review.data.unreviewed.size;
  if (count === 0) return null;
  return (
    <Text
      as="div"
      variant="body"
      className="border-b border-info/30 bg-info/10 px-md py-sm text-info"
    >
      <Stack direction="row" gap="sm" align="center" wrap>
        <Icon icon={mergeIcon} className={cn("size-4", rigidClass())} />
        <Fill as="span">
          {count === 1
            ? "1 config was auto-merged by an update, not reviewed yet"
            : `${count} configs were auto-merged by updates, not reviewed yet`}{" "}
          <DeveloperMark />
        </Fill>
        {showView !== null && (
          <Button
            variant="ghost"
            className="bg-info/20 hover:bg-info/30"
            onClick={() => showView(AUTO_MERGED_VIEW)}
          >
            Review
          </Button>
        )}
      </Stack>
    </Text>
  );
}
