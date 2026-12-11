import { serveCollection } from "@plugins/network/plugins/live/server";
import { flashcardsGenerations } from "../../core";
import { _flashcardsGenerations } from "./tables";

export const generationsServed = serveCollection(flashcardsGenerations, {
  from: _flashcardsGenerations,
});
