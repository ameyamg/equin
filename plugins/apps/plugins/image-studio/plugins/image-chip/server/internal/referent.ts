import { and, eq, isNull } from "drizzle-orm";
import { db } from "@plugins/database/server";
import type { IdReferent } from "@plugins/ids/server";
import { imgIdKind } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { _imageGenImages } from "@plugins/media/plugins/image-gen/plugins/images/server";

/** An `img-<id>`'s prompt, for the id registry and text a model reads — a trashed image reads as missing, as the gallery shows it. */
export async function resolveImageReferent(id: string): Promise<IdReferent> {
  const [image] = await db
    .select({ prompt: _imageGenImages.prompt })
    .from(_imageGenImages)
    .where(
      and(
        eq(_imageGenImages.id, imgIdKind.key(id)),
        isNull(_imageGenImages.deletedAt),
      ),
    )
    .limit(1);
  return image ? { found: true, title: image.prompt } : { found: false };
}
