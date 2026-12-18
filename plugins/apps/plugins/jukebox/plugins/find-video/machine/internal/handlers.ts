import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { searchSongVideos } from "../../core";
import { beginVideoSearch } from "../../server";
import { videoSearchJob } from "./search-job";

export const handleSearchSongVideos = implementMachine(
  searchSongVideos,
  async ({ body }) => {
    const { refresh, ...query } = body;
    const begun = await beginVideoSearch(query, refresh);
    if (begun === "start") await videoSearchJob.enqueue(query);
    return { kind: begun === "fresh" ? "fresh" : "started" };
  },
);
