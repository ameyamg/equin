import type { DataViewSectionIdentity, GroupBucket } from "../../core";

/**
 * A bucket's identity as its section carries it: the glyph and colour its
 * grouping copied off the value (an enum option's `icon` / `tint`, a tag's
 * `swatch`), or `undefined` when it declared none — so a section with no
 * identity has no `identity` key at all, and its header draws no chip or dot.
 * An ancestor (`GroupBucketAncestor`) carries only a `swatch`.
 */
export function bucketIdentity(
  bucket: Pick<GroupBucket, "icon" | "tint" | "swatch" | "image">,
): DataViewSectionIdentity | undefined {
  if (
    bucket.icon === undefined &&
    bucket.tint === undefined &&
    bucket.swatch === undefined &&
    bucket.image === undefined
  ) {
    return undefined;
  }
  return {
    ...(bucket.icon === undefined ? {} : { icon: bucket.icon }),
    ...(bucket.tint === undefined ? {} : { tint: bucket.tint }),
    ...(bucket.swatch === undefined ? {} : { swatch: bucket.swatch }),
    ...(bucket.image === undefined ? {} : { image: bucket.image }),
  };
}
