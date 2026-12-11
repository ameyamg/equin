import { defineConfig } from "@plugins/config_v2/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";

export const jukeboxPlayerConfig = defineConfig({
  fields: {
    autoplay: boolField({
      default: true,
      label: "Autoplay",
      description:
        "When the queue ends, keep playing YouTube's Mix for its last song (the continuation youtube.com plays). Off, playback stops at the end of the queue.",
    }),
  },
});
