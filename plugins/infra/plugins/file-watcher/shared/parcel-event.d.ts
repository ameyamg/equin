// The patched addon's extra event field (`parcel-addon`): an augmentation of
// `@parcel/watcher`'s Event, so every engine path that hands events on carries
// it typed.
export {};
declare module "@parcel/watcher" {
  interface Event {
    /**
     * The event carries FSEvents' `ItemModified` flag (marked by the patched
     * addon, `parcel-addon`): a content write, which the kernel raises only
     * when its writer CLOSES the file (`vn_close`, never `write(2)`) — its
     * ctime the last write, possibly minutes before. fseventsd also ORs that
     * flag into the path's next events for a few seconds (a rename onto a
     * path appended to 1.5 s before comes as `create` with it), so the event
     * may be a later one; either way no inode time dates it, and the
     * delivery-lag probe never times it. Absent on every other backend (each
     * reports a write at the write) and on what the engine makes up.
     */
    atClose?: true;
    /**
     * A DIRECTORY renamed to this path, there when the batch was read
     * (FSEvents: ItemRenamed — the patched addon, `parcel-addon`). Its entries
     * are never reported (they were written under another name), so the
     * engine walks it on a filtered watch (`createFolderArrivals`). Absent on
     * every other backend.
     */
    arrivedDir?: true;
  }
}
