# Removable volumes in the file explorer's Places → Locations

## Context

A USB drive mounted at `/Volumes/PHILIPS UFD` does not show in the Places
sidebar: Locations only has the startup volume (`files.computer.volume` at
`/`) and the Trash. Nothing lists the mounted volumes.

## Design

1. **`files.computer.volumes`** (file-systems core, `folders.ts`): a
   `liveValue`, no params, `needsMachine: COMPUTER`, schema
   `{ volumes: cappedList({ name, path }, { max: 64 }) }`.
2. **`listHostVolumes()`** (host-fs `server/internal/volume.ts`): the
   Finder's view of external volumes: `mount` output parsed for mount
   points directly under `/Volumes/` without `nobrowse` (which hides
   `Recovery`, the Preboot/VM system volumes and the like). The boot
   volume is never mounted under `/Volumes` (it's a symlink to `/`).
   Node's `statfs` does not expose `f_flags`, so `mount(8)` is the way to
   read `MNT_DONTBROWSE`. Off macOS (no `/Volumes`) the list is empty:
   this source covers macOS only.
3. **Served** (host-fs `machine/internal/reads.ts`): `serveValue` with
   `changes: "notified"`, pushed from `watchHostDir("/Volumes")`. Mounting
   or unmounting adds or removes the mount-point entry there.
4. **Place source** (places `web/internal/places.ts`): `removable-volumes`
   in `locations` after the startup volume, one row per volume
   (`id: volume:<path>`, a drive icon, its path), hidden under a stand-in
   home like the startup volume.

## Verification

- A unit test for the `mount` line parser (nobrowse, spaces in names, not
  under `/Volumes`).
- Build, then open `/files/browse/~` on the worktree: "PHILIPS UFD" shows
  under Locations and opens its folder.
