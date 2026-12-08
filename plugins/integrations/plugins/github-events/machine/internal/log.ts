import { defineLogSink } from "@plugins/primitives/plugins/log-channels/server";

export const githubEventsLog = defineLogSink({
  id: "github-events",
  description:
    "GitHub event forwarding on main: a catch-up or hook ping a machine sleep cut off, and that it was run again; a refused delivery with the running forwarders' repos and hook ids.",
});
