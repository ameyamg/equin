import { defineDetailSections } from "@plugins/primitives/plugins/detail-sections/web";
import type { WorkspaceCapability } from "@plugins/conversations/plugins/workspace/core";
import type { ReviewProps } from "./source";

/**
 * The review pane's sections. Each declares the workspace capabilities it
 * needs (`requires`, required — as a `Conversation.ActionBar` item does): a
 * section reading equin's own source (plugin changes) needs `equin-source`,
 * one reading any git checkout `git`. The pane and the button show only the
 * sections the conversation's workspace allows (`workspaceAllows`).
 */
export const Review = defineDetailSections<
  ReviewProps,
  { requires: readonly WorkspaceCapability[] }
>();
