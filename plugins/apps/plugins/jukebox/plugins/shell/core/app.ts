import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";

/** The Jukebox app: a listening library of songs, by tag and by artist. */
export const jukeboxApp = defineApp({
  id: "jukebox",
  name: "Jukebox",
  basePath: "/jukebox",
  icon: symbol("library-music"),
  category: ["Leisure", "Music"],
});
