/**
 * The roll's scroll as a feed the canvas reads, instead of a scene handle the
 * parent drives.
 *
 * The parent computes where the cursor sits (per frame, off the cursor store)
 * and `push`es it; the canvas subscribes ONLY while its scene is alive and
 * applies each push to it. So nothing outside the canvas holds the scene: a
 * scroll can't reach a scene the canvas has already destroyed — the parent's
 * own handle used to outlive the scene by one React render after a GPU loss
 * remount, and a cursor tick in that window threw "Cannot set properties of
 * null (setting 'y')" (report-1796755667-v565lk).
 */

/** Where the roll is scrolled to: the cursor in authored seconds (what the
 *  scene's scroll root moves by) and on the notes' beat axis (what the onset
 *  tracker advances on). */
export interface ScrollPosition {
  authoredSec: number;
  beat: number;
}

/** The read half, handed to the canvas. */
export interface ScrollFeed {
  /** The latest pushed position (the canvas applies it the moment its scene
   *  is up, so a paused roll lands right without waiting for a tick). */
  read(): ScrollPosition;
  /** Called on every push; `seek` is true for a jump (scrub, seek, score
   *  reset), which re-anchors the onset tracker instead of firing the notes
   *  the jump skipped. Returns the unsubscribe. */
  subscribe(onPush: (seek: boolean) => void): () => void;
}

export interface ScrollFeedSource extends ScrollFeed {
  push(position: ScrollPosition, seek: boolean): void;
}

export function createScrollFeed(): ScrollFeedSource {
  let latest: ScrollPosition = { authoredSec: 0, beat: 0 };
  const listeners = new Set<(seek: boolean) => void>();
  return {
    read: () => latest,
    subscribe(onPush) {
      listeners.add(onPush);
      return () => listeners.delete(onPush);
    },
    push(position, seek) {
      latest = position;
      for (const onPush of listeners) onPush(seek);
    },
  };
}
