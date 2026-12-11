import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { opensPane } from "@plugins/primitives/plugins/app-shell/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JukeboxShell } from "@plugins/apps/plugins/jukebox/plugins/shell/web";
import { allSongsPane, artistPane, tagPane } from "./internal/panes";
import {
  AddToQueueAction,
  GoToArtistAction,
  OpenSourceAction,
  PlayNextAction,
  PlaySongAction,
  SongActions,
  useSongPlaying,
} from "./internal/song-actions";
import { TagTreeRegion } from "./components/tag-tree";
import { songPresentation } from "./internal/fields";

export default {
  description:
    "The Jukebox library: the sidebar's All songs entry and Tags region — the one nested tag tree (a neutral mark, no colours, a song count and a hover Shuffle per tag) with the artists of each tag nested under it (those with more than one song, at most six, then \"N more artists\" / \"Show fewer\"; the open artist always listed) — and the song view each opens: a DataView over the songs scoped to all songs, a tag (its sub-tags' songs too) or an artist, as a list or a gallery of YouTube stills (a dead video dimmed), grouped by artist (an avatar per group, one-song unknown artists folded into Other artists), genre, year saved or source. A tag's header shows its cover mosaic, counts and Shuffle; an artist's its avatar, counts, Play / Shuffle and its tags. Row actions: Play (the scope from the row, in the view's order), Play next, Add to queue, Go to artist, Open on YouTube; a group header's Play plays the whole group read from the server.",
  contributions: [
    songPresentation,
    Pane.Register({ pane: allSongsPane }),
    Pane.Register({ pane: tagPane }),
    Pane.Register({ pane: artistPane }),
    JukeboxShell.Sidebar({
      id: "all-songs",
      title: "All songs",
      icon: symbol("library-music"),
      opens: opensPane(allSongsPane, {}),
    }),
    JukeboxShell.Sidebar({
      id: "tags",
      title: "Tags",
      icon: symbol("label"),
      component: TagTreeRegion,
      rail: "cells",
    }),
    SongActions({
      id: "play",
      zone: "primary",
      useActive: useSongPlaying,
      component: PlaySongAction,
    }),
    SongActions({ id: "play-next", component: PlayNextAction }),
    SongActions({ id: "add-to-queue", component: AddToQueueAction }),
    SongActions({ id: "go-to-artist", component: GoToArtistAction }),
    SongActions({ id: "open-source", component: OpenSourceAction }),
  ],
  slots: {
    "jukebox-songs": allSongsPane,
    "jukebox-tag": tagPane,
    "jukebox-artist": artistPane,
    "song-actions": SongActions,
  },
} satisfies PluginDefinition;
