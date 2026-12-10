import {
  ASPECT_RATIOS,
  modelAspectRatios,
  modelQualities,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";

/** A provider as the tool's model list reads it: its account and its models. */
export interface ListedProvider {
  label: string;
  maker: string | null;
  authProviderId: string | null;
  models: readonly ImageModel[];
}

/** One model as the list names it, with its price per image. */
function modelLine(
  model: ImageModel,
  maker: string | null,
  isDefault: boolean,
  maxToolCount: number,
): string {
  const { pricing } = model;
  const price =
    pricing.kind === "flat"
      ? `$${pricing.usdPerImage.toFixed(3)}/image`
      : modelQualities(model)
          .map((q) => `${q} $${(pricing.usdPerImage[q] ?? 0).toFixed(3)}`)
          .join(", ") + " per image";
  const ratios = modelAspectRatios(model);
  const caps = [
    model.maxReferences > 0
      ? `up to ${model.maxReferences} references`
      : "no references",
    model.transparency ? "transparency" : null,
    ratios.length === ASPECT_RATIOS.length
      ? null
      : `sizes ${ratios.join(", ")}`,
    `≤${Math.min(model.maxCount, maxToolCount)} per call`,
  ]
    .filter((c) => c !== null)
    .join(", ");
  const by = model.family === maker ? "" : ` (by ${model.family})`;
  return `- \`${model.id}\`${isDefault ? " (default)" : ""} — ${model.label}${by}: ${model.description} ${price}; ${caps}.`;
}

/**
 * The tool's model list: one block per provider, headed by the account that
 * bills its models — so a model two accounts sell (Nano Banana 3 direct and
 * through a marketplace) is two ids, each under the account it charges.
 */
export function modelListLines(
  providers: readonly ListedProvider[],
  defaultModelId: string | null,
  maxToolCount: number,
): string[] {
  const blocks = providers.filter((p) => p.models.length > 0);
  if (blocks.length === 0) return ["Models: (none installed)"];
  return [
    "Models, by the account that bills them — the id names the account (a model two accounts sell has one id under each):",
    ...blocks.flatMap((p) => [
      p.authProviderId === null
        ? `${p.label} — free, no account:`
        : `Billed to the user's ${p.label} account:`,
      ...p.models.map((m) =>
        modelLine(m, p.maker, m.id === defaultModelId, maxToolCount),
      ),
    ]),
  ];
}
