import { defineCliCommand } from "@plugins/framework/plugins/cli/core";

/**
 * `./equin jukebox …` — the Jukebox app's terminal verbs. The import boots
 * this checkout's backend in `exec` mode (it needs the DB), so the checkout
 * must have been built once.
 */
export default defineCliCommand({
  name: "jukebox",
  description: "Jukebox app maintenance (imports, …)",
  subcommands: [
    defineCliCommand<[string], Record<string, never>>({
      name: "import",
      description:
        'Add the songs of a JSON file — { "songs": [{ "title", "url", "artist"?, "tags": [["Genre", "Sub-tag"], …], "addedAt", "inbox"? }] } — to this checkout\'s library. Idempotent by url: a link already in the library is skipped, never overwritten.',
      arguments: [{ name: "<file>", description: "The songs file (.json)" }],
      run: () => import("./internal/run"),
    }),
  ],
});
