/**
 * The filed page: every card carries the draft page's URL and how it was
 * drawn — there is no toggle — and nothing when the draft is about no page.
 */
import { describe, expect, it } from "vitest";
import type { FetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import type { TaskChainSubmitBody } from "@plugins/tasks/core";
import { asPluginId } from "@plugins/framework/plugins/plugin-id/core";
import type { FiledPage } from "../draft-page";
import { submitChain } from "../internal/submit";

async function filedPages(
  page: FiledPage | null,
): Promise<(FiledPage | undefined)[]> {
  let body: TaskChainSubmitBody | undefined;
  const fetchEndpoint = (async (_e: unknown, _p: unknown, init: unknown) => {
    body = (init as { body: TaskChainSubmitBody }).body;
    return { taskIds: ["task-1", "task-2"] };
  }) as unknown as FetchEndpoint;
  const card = (localId: string) => ({
    localId,
    text: `fix ${localId}`,
    options: {},
    linkedToPrev: true,
  });
  const outcome = await submitChain(fetchEndpoint, {
    cards: [card("a"), card("b")],
    target: { kind: "root" },
    filedFrom: asPluginId("tasks.task-draft-form"),
    relate: undefined,
    page,
    options: [],
  });
  expect(outcome.ok).toBe(true);
  return body!.cards.map((c) => c.page);
}

const phone: FiledPage = {
  url: "http://x/",
  view: {
    phone: true,
    mobileView: false,
    touch: true,
    mouse: false,
    width: 390,
    height: 844,
  },
};

describe("submitChain's page", () => {
  it("attaches the page's URL and view to every card", async () => {
    expect(await filedPages(phone)).toEqual([phone, phone]);
  });

  it("attaches a URL whose view the filer could not see", async () => {
    const page = { url: "http://x/", view: null };
    expect(await filedPages(page)).toEqual([page, page]);
  });

  it("attaches nothing for a draft about no page", async () => {
    expect(await filedPages(null)).toEqual([undefined, undefined]);
  });
});
