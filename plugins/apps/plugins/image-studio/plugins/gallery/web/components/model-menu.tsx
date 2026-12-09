import {
  useState,
  type KeyboardEvent,
  type RefObject,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSection,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  cn,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { accountPane } from "@plugins/auth/web";
import { MAX_COMPARISON_VARIANTS } from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  modelQualities,
  type ImageModel,
  type Quality,
  type SizePreset,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  PairSwatch,
  formatUsd,
  pairKey,
  qualityWord,
  selectionLabel,
  type ModelPair,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import type { ModelAccess, ProviderAccess } from "../internal/model-access";
import {
  menuStateOf,
  pairUsd,
  pickOnly,
  pickOnlyQuality,
  pickedModels,
  toggleModel,
  toggleQuality,
  type MenuState,
} from "../internal/selection";

const modelIcon = symbol("neurology");
const checkIcon = symbol("check");

/** The model chip's words for `pairs`, the catalog naming each model. */
export function chipLabel(
  pairs: readonly ModelPair[],
  offered: readonly ImageModel[],
): string {
  return selectionLabel(
    pairs,
    (id) => offered.find((m) => m.id === id)?.label ?? id,
  );
}

/**
 * The model menu: one list grouped under the accounts that bill (each
 * group's heading the provider's catalog label; an account not connected is
 * a "Connect in Accounts" row). A row is a model — "by <maker>" when its
 * account does not make it, the default marked, its price — and a box: a
 * click on the row picks that model alone and closes the menu, the box (or
 * Space) adds it to the comparison or takes it out. A model with qualities
 * opens them on hover, each with its price and its own box, so a send is a
 * set of (model, quality) pairs; its ticked qualities are kept while it is
 * not picked (its default ticked from the start). The footer is always
 * there and nothing reflows on a pick, so no row moves while picking. The
 * menu hangs off `anchor` (the composer), not its chip: a pick relabels the
 * chip and the pills before it ("×1" → "×1 each"), so the chip moves.
 */
export function ModelMenu({
  access,
  pairs,
  size,
  anchor,
  onChange,
}: {
  access: ModelAccess;
  pairs: readonly ModelPair[];
  size: SizePreset;
  /** The steady box the menu opens above, its start edge on the box's. */
  anchor: RefObject<HTMLElement | null>;
  onChange: (pairs: ModelPair[]) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  // The ticked qualities of quality models not picked now (a picked one's
  // are its pairs): what a click on its row, or its box, picks.
  const [memory, setMemory] = useState<Record<string, readonly Quality[]>>({});
  const base = menuStateOf(pairs, access.offered);
  const picked = new Set(pickedModels(pairs));
  const state: MenuState = {
    pairs,
    qualities: Object.fromEntries(
      Object.entries(base.qualities).map(([id, qs]) => [
        id,
        picked.has(id) ? qs : (memory[id] ?? qs),
      ]),
    ),
  };
  // Why the last click changed nothing (the operations hand the same state
  // back when they refuse), shown in the footer until the next change.
  const [refused, setRefused] = useState<string | null>(null);
  const apply: Apply = (next, close, why) => {
    if (next === state) {
      setRefused(why);
      return;
    }
    setRefused(null);
    setMemory({ ...next.qualities });
    if (next.pairs !== state.pairs) onChange([...next.pairs]);
    if (close) setOpen(false);
  };
  const label = chipLabel(pairs, access.offered);
  const multi = pairs.length > 1;
  const total = pairs.reduce((sum, p) => {
    const model = access.offered.find((m) => m.id === p.modelId);
    return sum + (model === undefined ? 0 : (pairUsd(model, p, size) ?? 0));
  }, 0);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            aria-label={`Image model: ${label}`}
            tooltip={
              multi
                ? pairs.map((p) => pairName(p, access)).join(", ")
                : undefined
            }
            tooltipSide="top"
            className="text-muted-foreground"
          />
        }
      >
        {multi ? (
          <span className="studio-mm-dots" aria-hidden>
            {pairs.map((p, k) => (
              <PairSwatch key={pairKey(p)} index={k} />
            ))}
          </span>
        ) : (
          <Icon icon={modelIcon} />
        )}
        {label}
      </DropdownMenuTrigger>
      {/* `menu`: fixed at the theme's menu width (the mockup's 330px), so
          the prices line up in one column whatever the names. */}
      <DropdownMenuContent
        side="top"
        align="start"
        anchor={anchor}
        width="menu"
        className="studio-mm"
        aria-label="Image models"
      >
        {access.providers.map((provider) => (
          <DropdownMenuSection
            key={provider.entry.id}
            label={provider.entry.label}
            className="studio-mm-group"
          >
            {provider.access === "connected" ? (
              provider.entry.models.map((model) =>
                modelQualities(model).length === 0 ? (
                  <ModelRow
                    key={model.id}
                    model={model}
                    provider={provider}
                    access={access}
                    state={state}
                    size={size}
                    apply={apply}
                  />
                ) : (
                  <QualityModelRow
                    key={model.id}
                    model={model}
                    provider={provider}
                    access={access}
                    state={state}
                    size={size}
                    apply={apply}
                  />
                ),
              )
            ) : (
              <NotConnectedRow provider={provider} />
            )}
          </DropdownMenuSection>
        ))}
        <div className="studio-mm-foot">
          <Text
            variant="caption"
            tone="muted"
            className="whitespace-nowrap"
            role="status"
          >
            {refused ?? (pairs.length === 1 ? "1 model" : label)}
          </Text>
          <Fill />
          <Text
            variant="caption"
            className="font-mono"
            title="One image of each"
          >
            {formatUsd(total)}
          </Text>
          <Button variant="link" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A pair in words for the chip's tooltip: "GPT Image 2.6 · High (Runware)". */
function pairName(pair: ModelPair, access: ModelAccess): string {
  const provider = access.providers.find((p) =>
    p.entry.models.some((m) => m.id === pair.modelId),
  );
  const model = provider?.entry.models.find((m) => m.id === pair.modelId);
  const q = qualityWord(pair.quality);
  return `${model?.label ?? pair.modelId}${q === null ? "" : ` · ${q}`}${provider === undefined ? "" : ` (${provider.entry.label})`}`;
}

/**
 * Takes an operation's result: `next` is the state handed back unchanged
 * when the operation refused — then `why` is said instead.
 */
type Apply = (next: MenuState, close: boolean, why: string) => void;

/** Why adding did nothing: the comparison is full. */
const FULL = `At most ${MAX_COMPARISON_VARIANTS} in a comparison`;
/** Why removing did nothing: it was the last one. */
const LAST = "Keep at least one";

interface RowProps {
  model: ImageModel;
  provider: ProviderAccess;
  access: ModelAccess;
  state: MenuState;
  size: SizePreset;
  apply: Apply;
}

/** Whether a pointer event landed on a row's box (its own click: add or remove). */
function onBox(e: MouseEvent): boolean {
  return (e.target as Element).closest("[data-studio-box]") !== null;
}

/**
 * Space on a row toggles its box, as a click on the box does; Enter (base-ui's
 * own) is the row's click. The row's own Space handler (a click) is skipped.
 */
function spaceToggles(toggle: () => void) {
  return (e: KeyboardEvent & { preventBaseUIHandler?: () => void }) => {
    if (e.key !== " ") return;
    e.preventDefault();
    e.preventBaseUIHandler?.();
    toggle();
  };
}

/** A model's name, its maker when its account does not make it, and the default mark. */
function ModelName({
  model,
  provider,
  access,
}: Omit<RowProps, "state" | "size" | "apply">): ReactNode {
  return (
    <Fill className="studio-mm-name">
      <span className="truncate">{model.label}</span>
      {model.family === provider.entry.maker ? null : (
        <span className="studio-mm-by">by {model.family}</span>
      )}
      {access.defaultModel?.id === model.id ? (
        <span className="studio-mm-default">default</span>
      ) : null}
    </Fill>
  );
}

/** A model with no quality knob: one pair. */
function ModelRow({
  model,
  provider,
  access,
  state,
  size,
  apply,
}: RowProps): ReactNode {
  const picked = state.pairs.some((p) => p.modelId === model.id);
  const usd = pairUsd(model, { modelId: model.id, quality: null }, size);
  const toggle = () =>
    apply(toggleModel(state, model.id), false, picked ? LAST : FULL);
  return (
    <DropdownMenuItem
      closeOnClick={false}
      className="studio-mm-row"
      aria-label={`${model.label}${picked ? ", picked" : ""}`}
      onKeyDown={spaceToggles(toggle)}
      onClick={(e) => {
        if (onBox(e)) toggle();
        else apply(pickOnly(state, model.id), true, FULL);
      }}
    >
      <Box
        on={picked}
        title={picked ? "Remove from the comparison" : "Add to the comparison"}
      />
      <ModelName model={model} provider={provider} access={access} />
      <Price usd={usd} />
    </DropdownMenuItem>
  );
}

/** A model with qualities: its ticked ones on the row, each quality on hover. */
function QualityModelRow({
  model,
  provider,
  access,
  state,
  size,
  apply,
}: RowProps): ReactNode {
  const picked = state.pairs.some((p) => p.modelId === model.id);
  const ticked = state.qualities[model.id] ?? [];
  const usd = ticked.reduce<number | null>((sum, quality) => {
    const one = pairUsd(model, { modelId: model.id, quality }, size);
    return sum === null || one === null ? null : sum + one;
  }, 0);
  const toggle = () =>
    apply(toggleModel(state, model.id), false, picked ? LAST : FULL);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger
        className="studio-mm-row"
        aria-label={`${model.label}${picked ? `, picked at ${ticked.map((q) => qualityWord(q) ?? q).join(" and ")} quality` : ""}`}
        onKeyDown={spaceToggles(toggle)}
        onClick={(e) => {
          if (onBox(e)) toggle();
          else apply(pickOnly(state, model.id), true, FULL);
        }}
      >
        <Box
          on={picked}
          count={picked ? ticked.length : 1}
          title={
            picked ? "Remove from the comparison" : "Add to the comparison"
          }
        />
        <ModelName model={model} provider={provider} access={access} />
        <Price
          usd={usd}
          title={ticked.map((q) => qualityWord(q)).join(" + ")}
        />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        className="studio-mm-sub"
        aria-label={`${model.label} qualities`}
      >
        {modelQualities(model).map((quality) => {
          const on = ticked.includes(quality);
          const toggleOne = () =>
            apply(
              toggleQuality(state, model.id, quality),
              false,
              on ? LAST : FULL,
            );
          return (
            <DropdownMenuItem
              key={quality}
              closeOnClick={false}
              className="studio-mm-row"
              aria-label={`${qualityWord(quality)}${on ? ", ticked" : ""}`}
              onKeyDown={spaceToggles(toggleOne)}
              onClick={(e) => {
                if (onBox(e)) toggleOne();
                else
                  apply(pickOnlyQuality(state, model.id, quality), true, FULL);
              }}
            >
              <Box on={on} soft={on && !picked} />
              <Fill className="studio-mm-name">
                <span>{qualityWord(quality)}</span>
                {quality === defaultQualityOf(model) ? (
                  <span className="studio-mm-by">default</span>
                ) : null}
              </Fill>
              <Price
                usd={pairUsd(model, { modelId: model.id, quality }, size)}
              />
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** The quality a model's row starts ticked at (its default settings'). */
function defaultQualityOf(model: ImageModel): Quality | null {
  const ticked = menuStateOf([], [model]).qualities[model.id];
  return ticked?.[0] ?? null;
}

/** An account not connected: its models wait behind its Accounts row. */
function NotConnectedRow({
  provider,
}: {
  provider: ProviderAccess;
}): ReactNode {
  const openPane = useOpenPane();
  const accountId = provider.entry.authProviderId;
  return (
    <DropdownMenuItem
      className="studio-mm-off"
      disabled={accountId === null}
      {...(accountId === null
        ? {}
        : openPane.link(accountPane, { accountId }, { mode: "root" }))}
    >
      <span className="studio-mm-off-dot" aria-hidden />
      <Fill>Not connected</Fill>
      <span className="studio-mm-off-link">Connect in Accounts →</span>
    </DropdownMenuItem>
  );
}

/** A row's box: ticked, its count of ticked qualities when several, softer when only remembered. */
function Box({
  on,
  count = 1,
  soft = false,
  title,
}: {
  on: boolean;
  count?: number;
  soft?: boolean;
  title?: string;
}): ReactNode {
  return (
    <span
      data-studio-box=""
      title={title}
      className={cn(
        "studio-cb",
        on && "studio-cb-on",
        soft && "studio-cb-soft",
      )}
    >
      {on ? (
        count > 1 ? (
          <span className="studio-cb-count">{count}</span>
        ) : (
          // `text-current`: the box's own ink (dark on the accent). A
          // menu row tints every glyph carrying no colour class of its own.
          <Icon icon={checkIcon} className="text-current" />
        )
      ) : null}
    </span>
  );
}

function Price({
  usd,
  title,
}: {
  usd: number | null;
  title?: string;
}): ReactNode {
  return (
    <span className="studio-mm-price" title={title}>
      {usd === null ? "—" : formatUsd(usd)}
    </span>
  );
}
