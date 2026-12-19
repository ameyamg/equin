export {
  autoMergeSummarySchema,
  autoMergeStateSchema,
  configAutoMerge,
  configAutoMerges,
} from "./internal/resources";
export type {
  AutoMergeStateView,
  AutoMergeSummary,
} from "./internal/resources";
export {
  acknowledgeAutoMerge,
  resolveAutoMergeField,
  undoAutoMerge,
} from "./internal/endpoints";
export {
  AUTO_MERGE_ACTION_KIND,
  AUTO_MERGE_NOTIFICATION_TYPE,
  autoMergeDescription,
  autoMergePayloadSchema,
  configDisplayName,
} from "./internal/notification";
export type { AutoMergePayload } from "./internal/notification";
export { placementNotes, placementSummary } from "./internal/placement-text";
export {
  MERGE_COLUMNS,
  ORIGIN_COLUMN,
  prepareReviewDiff,
  reviewColumns,
  reviewDiffRows,
  startsOpen,
} from "./internal/review-diff";
export type {
  PreparedReview,
  ReviewAttention,
  ReviewCell,
  ReviewColumn,
  ReviewConflict,
  ReviewNode,
  ReviewOpen,
  ReviewRole,
  ReviewRow,
  ReviewSeg,
  ReviewSide,
} from "./internal/review-diff";
export { autoMergeReview } from "./internal/review-state";
export type { AutoMergeReview } from "./internal/review-state";
