import type { PageView } from "@plugins/primitives/plugins/dom/plugins/input-mode/core";
import { tasksSourceUrl } from "./tables";

/** Records the page a task was filed from: its URL, and how it was drawn
 *  (`null` when the filer could not see it). */
export async function setTaskSourceUrl(
  taskId: string,
  page: { url: string; view: PageView | null },
): Promise<void> {
  await tasksSourceUrl.upsert(taskId, { url: page.url, view: page.view });
}
