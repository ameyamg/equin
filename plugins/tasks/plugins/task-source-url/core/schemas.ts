import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { PageViewSchema } from "@plugins/primitives/plugins/dom/plugins/input-mode/core";
import { defineExtensionShape } from "@plugins/infra/plugins/entity-extensions/core";
import { liveCollection, liveValue } from "@plugins/network/plugins/live/core";

// The page a task was filed from, stored in the `tasks_ext_source_url`
// entity-extension table (1:1 per task). Written once, when the draft form
// files a task about a page; never edited, and never inherited by subtasks.
// `view` is how that page was drawn (phone layout, real phone or Mobile view,
// viewport); null when the filer could not see it (a companion about another
// tab) or the task was filed before views were recorded.
export const taskSourceUrlShape = defineExtensionShape({
  key: "taskId",
  fields: {
    url: textField(),
    view: nullable(jsonField({ schema: PageViewSchema })),
  },
});

// Each task's stored source url, by task id — what `attemptSourceUrl`
// follows (lookup-only: `:rows` alone).
export const taskSourceUrls = liveCollection("task-source-urls", {
  from: taskSourceUrlShape,
  id: "taskId",
});

const AttemptSourceUrlSchema = z.object({ url: z.string().nullable() });
export type AttemptSourceUrl = z.infer<typeof AttemptSourceUrlSchema>;

// Keyed by attempt: an attempt id is its worktree, which is what a caller
// opening the app holds. The stored URL wins; without one, the url of the
// first `<ui-context>` in the task's prompt. `url: null` = neither exists.
// A live value rather than a one-shot request: a read made while the server
// restarts recovers with the socket instead of failing for good.
export const attemptSourceUrl = liveValue("task-source-url.by-attempt", {
  schema: AttemptSourceUrlSchema,
  params: ["attemptId"],
});
