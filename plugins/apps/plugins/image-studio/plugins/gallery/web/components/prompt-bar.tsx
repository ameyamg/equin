import { useRef, useState, type ReactNode } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Textarea,
  WithTooltip,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { submitKept } from "@plugins/primitives/plugins/kept-state/web";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useClockParam, useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  EndpointError,
  getEndpointErrorMessage,
  useFetchEndpoint,
} from "@plugins/infra/plugins/endpoints/web";
import { PLAIN_GESTURE } from "@plugins/primitives/plugins/link-gesture/core";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { ForAudience } from "@plugins/audience/plugins/developer-mark/web";
import {
  MAX_IMAGES_PER_REQUEST,
  createImageRequestEndpoint,
  imageGenSpend,
  IMAGE_GEN_SPEND_MONTH,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  SIZE_PRESETS,
  estimateCostUsd,
  fitSettings,
  modelQualities,
  type GenerationSettings,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  canvasPane,
  formatUsd,
  qualityWord,
  sizeWord,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import type { ModelAccess } from "../internal/model-access";
import { usePromptDraft } from "../internal/prompt-draft";
import "./prompt-bar.css";

const sizeIcon = symbol("crop-free");
const qualityIcon = symbol("high-quality");
const countIcon = symbol("filter-none");
const modelIcon = symbol("neurology");
const sendIcon = symbol("arrow-upward");

/**
 * The floating prompt bar (D5: generates directly, no agent turn): the
 * prompt (Enter sends, Shift+Enter a new line), pills for Size, Quality, ×n
 * and Model (the offered models, grouped by family; the test model a
 * developer's), the estimate, and the month's spend against the budget in
 * its tooltip. A request opens its canvas.
 */
export function PromptBar({ access }: { access: ModelAccess }): ReactNode {
  const {
    prompt: promptBinding,
    pick: pickBinding,
    inputRef,
  } = usePromptDraft();
  const [prompt, , , promptHandle] = promptBinding;
  const [pick, setPick] = pickBinding;
  const fetchEndpoint = useFetchEndpoint();
  const openPane = useOpenPane();
  const [refused, setRefused] = useState<string | null>(null);
  // One request at a time: a generation is paid, and Enter (unlike the send
  // button, which pends) can fire again before the first answer lands.
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const model =
    access.offered.find((m) => m.id === pick.modelId) ?? access.defaultModel;
  if (model === null) return null;
  const settings = fitSettings(model, pick.settings);
  const estimate = estimateCostUsd(model, settings);
  const setSettings = (patch: Partial<GenerationSettings>) =>
    setPick({ ...pick, settings: { ...settings, ...patch } });

  const submit = async () => {
    if (prompt.trim() === "") return;
    await oneAtATime(sending, setPending, send);
  };
  const send = async () => {
    setRefused(null);
    // The prompt is cleared only once the request is taken: a refusal (over
    // budget, a misfit) leaves it to be fixed, a reload in between keeps it.
    const sent = await submitKept(promptHandle, async (text) => {
      try {
        const { requestId } = await fetchEndpoint(
          createImageRequestEndpoint,
          {},
          { body: { prompt: text.trim(), model: model.id, settings } },
        );
        return { ok: true as const, requestId };
      } catch (err) {
        if (!(err instanceof EndpointError)) throw err;
        setRefused(getEndpointErrorMessage(err));
        return { ok: false as const };
      }
    });
    if (!sent.ok) return;
    openPane
      .to(canvasPane, { requestId: sent.requestId }, { mode: "root" })
      .open(PLAIN_GESTURE);
  };

  const qualities = modelQualities(model);
  const maxCount = Math.min(model.maxCount, MAX_IMAGES_PER_REQUEST);
  return (
    <div className="studio-dock">
      <div className="studio-composer">
        <Textarea
          ref={inputRef}
          keep={promptBinding}
          rows={1}
          placeholder="Describe a new image…"
          aria-label="Describe a new image"
          className="studio-composer-input"
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <Line className="studio-composer-controls">
          <Pill
            icon={sizeIcon}
            title="Size"
            value={sizeWord(settings.size)}
            current={settings.size}
            onPick={(size) =>
              setSettings({ size: size as GenerationSettings["size"] })
            }
            options={SIZE_PRESETS.map((s) => ({
              id: s,
              label: sizeWord(s),
              hint: `${model.sizes[s].width}×${model.sizes[s].height}`,
            }))}
          />
          {qualities.length === 0 || settings.quality === null ? null : (
            <Pill
              icon={qualityIcon}
              title="Quality"
              value={qualityWord(settings.quality) ?? ""}
              current={settings.quality}
              onPick={(q) =>
                setSettings({ quality: q as GenerationSettings["quality"] })
              }
              options={qualities.map((q) => ({
                id: q,
                label: qualityWord(q) ?? q,
              }))}
            />
          )}
          <Pill
            icon={countIcon}
            title="Images per request"
            value={`×${settings.count}`}
            current={String(settings.count)}
            onPick={(n) => setSettings({ count: Number(n) })}
            options={Array.from({ length: maxCount }, (_, i) => ({
              id: String(i + 1),
              label: i === 0 ? "1 image" : `${i + 1} images`,
            }))}
          />
          <ModelPill
            access={access}
            model={model}
            onPick={(m) =>
              setPick({ modelId: m.id, settings: fitSettings(m, settings) })
            }
          />
          <Fill />
          <Cost estimate={estimate} />
          <IconButton
            icon={sendIcon}
            label="Generate"
            variant="default"
            className="studio-go"
            disabled={prompt.trim() === "" || !estimate.ok || pending}
            onClick={submit}
          />
        </Line>
        {refused === null ? null : (
          <Text
            variant="caption"
            tone="destructive"
            className="studio-composer-refusal"
          >
            {refused}
          </Text>
        )}
      </div>
    </div>
  );
}

/**
 * Run `work` unless one is already running (`busy`), flagging it pending
 * meanwhile. Module-level so the try/finally stays out of the component (the
 * React Compiler does not lower one).
 */
async function oneAtATime<T>(
  busy: { current: boolean },
  setPending: (pending: boolean) => void,
  work: () => Promise<T>,
): Promise<T | undefined> {
  if (busy.current) return undefined;
  busy.current = true;
  setPending(true);
  try {
    return await work();
  } finally {
    busy.current = false;
    setPending(false);
  }
}

/** The estimate, and the month's spend against the budget in its tooltip. */
function Cost({
  estimate,
}: {
  estimate: ReturnType<typeof estimateCostUsd>;
}): ReactNode {
  const spend = useLive(imageGenSpend, {
    month: useClockParam(IMAGE_GEN_SPEND_MONTH),
  });
  const tooltip = foldResource(spend, {
    loading: () => "Estimated cost",
    error: (error) =>
      `Estimated cost — this month's spend could not be read: ${error.message}`,
    ready: (s) =>
      `Estimated cost — ${formatUsd(s.spentUsd)} of ${formatUsd(s.budgetUsd)} spent this month`,
  });
  return (
    <WithTooltip content={estimate.ok ? tooltip : estimate.reasons.join("; ")}>
      <Text variant="caption" tone="faint" className="studio-cost font-mono">
        {estimate.ok ? formatUsd(estimate.usd) : "—"}
      </Text>
    </WithTooltip>
  );
}

interface PillOption {
  id: string;
  label: ReactNode;
  hint?: string;
}

function Pill({
  icon,
  title,
  value,
  current,
  options,
  onPick,
}: {
  icon: IconRef;
  title: string;
  value: string;
  current: string;
  options: readonly PillOption[];
  onPick: (id: string) => void;
}): ReactNode {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            aria-label={`${title}: ${value}`}
            className="text-muted-foreground"
          />
        }
      >
        <Icon icon={icon} />
        {value}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{title}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={current} onValueChange={onPick}>
            {options.map((o) => (
              <DropdownMenuRadioItem key={o.id} value={o.id} closeOnClick>
                <Fill>{o.label}</Fill>
                {o.hint === undefined ? null : (
                  <Text variant="caption" tone="faint" className="font-mono">
                    {o.hint}
                  </Text>
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The model pill: the offered models grouped by family; the test model marked a developer's. */
function ModelPill({
  access,
  model,
  onPick,
}: {
  access: ModelAccess;
  model: ImageModel;
  onPick: (model: ImageModel) => void;
}): ReactNode {
  const testProviders = new Set(
    access.providers
      .filter((p) => p.access === "test")
      .map((p) => p.entry.id as string),
  );
  const families = new Map<string, ImageModel[]>();
  for (const m of access.offered) {
    const list = families.get(m.family) ?? [];
    list.push(m);
    families.set(m.family, list);
  }
  // One model offered by two providers (Nano Banana 3 direct from Google and
  // through another provider) reads the same: name the provider beside it.
  const providerLabel = new Map(
    access.providers.map((p) => [p.entry.id as string, p.entry.label]),
  );
  const labelCount = new Map<string, number>();
  for (const m of access.offered)
    labelCount.set(m.label, (labelCount.get(m.label) ?? 0) + 1);
  const via = (m: ImageModel): string | null =>
    (labelCount.get(m.label) ?? 0) > 1
      ? (providerLabel.get(m.provider) ?? m.provider)
      : null;
  const current = via(model);
  const currentLabel =
    current === null ? model.label : `${model.label} · ${current}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            aria-label={`Image model: ${currentLabel}`}
            className="text-muted-foreground"
          />
        }
      >
        <Icon icon={modelIcon} />
        {currentLabel}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top">
        <DropdownMenuRadioGroup
          value={model.id}
          onValueChange={(id) => {
            const picked = access.offered.find((m) => m.id === id);
            if (picked === undefined)
              throw new Error(`Image model ${String(id)} is not offered`);
            onPick(picked);
          }}
        >
          {[...families].map(([family, models]) => (
            <DropdownMenuGroup key={family}>
              <DropdownMenuLabel>{family}</DropdownMenuLabel>
              {models.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id} closeOnClick>
                  <Fill>
                    {testProviders.has(m.provider) ? (
                      <ForAudience audience="developer" mark="inline">
                        {m.label}
                      </ForAudience>
                    ) : (
                      m.label
                    )}
                  </Fill>
                  {via(m) === null ? null : (
                    <Text variant="caption" tone="faint">
                      {via(m)}
                    </Text>
                  )}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
