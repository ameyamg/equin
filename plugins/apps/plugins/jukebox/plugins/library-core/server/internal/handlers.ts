import { implement } from "@plugins/infra/plugins/endpoints/server";
import { addSong, deleteSong, updateSong } from "../../core";
import {
  addSong as saveSong,
  deleteSong as removeSong,
  updateSong as editSong,
} from "./songs-repo";

export const handleAddSong = implement(addSong, async ({ body }) =>
  saveSong(body),
);

export const handleUpdateSong = implement(
  updateSong,
  async ({ params, body }) => editSong(params.id, body),
);

export const handleDeleteSong = implement(deleteSong, async ({ params }) => {
  await removeSong(params.id);
});
