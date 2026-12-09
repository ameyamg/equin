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
  Popover,
  PopoverContent,
  PopoverTrigger,
  Textarea,
  WithTooltip,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { UploadDropzone } from "@plugins/infra/plugins/attachments/plugins/upload-dropzone/web";
import { submitKept } from "@plugins/primitives/plugins/kept-state/web";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useClockParam, useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  EndpointError,
  getEndpointErrorMessage,
  useFetchEndpoint,
  type FetchEndpoint,
} from "@plugins/infra/plugins/endpoints/web";
import { PLAIN_GESTURE } from "@plugins/primitives/plugins/link-gesture/core";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { ForAudience } from "@plugins/audience/plugins/developer-mark/web";
import {
  MAX_IMAGES_PER_REQUEST,
  MAX_IMAGE_REFERENCES,
  createImageRequestEndpoint,
  imageGenSpend,
  IMAGE_GEN_SPEND_MONTH,
  type ImageReference,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  SIZE_PRESETS,
  estimateCostUsd,
  fitSettings,
  modelQualities,
  requestMisfits,
  type GenerationSettings,
  type ImageModelId,
  type ImageModel,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  canvasPane,
  formatUsd,
  qualityWord,
  sizeWord,
  SmallPicture,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import type { ModelAccess } from "../internal/model-access";
import {
  attachmentReference,
  toImageReference,
  usePromptDraft,
  type DraftReference,
} from "../internal/prompt-draft";
import "./prompt-bar.css";

const sizeIcon = symbol("crop-free");
const qualityIcon = symbol("high-quality");
const countIcon = symbol("filter-none");
const modelIcon = symbol("neurology");
const sendIcon = symbol("arrow-upward");
const referenceIcon = symbol("add-photo-alternate");
const removeIcon = symbol("close");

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
    references: referencesBinding,
    addReference,
    inputRef,
  } = usePromptDraft();
  const [references, setReferences, , referencesHandle] = referencesBinding;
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
  // What the model refuses about this request (references included: too
  // many, or none taken after a model change). Settings are already fitted,
  // so in practice only the reference count can misfit here.
  const misfits = requestMisfits(model, {
    settings,
    referenceCount: references.length,
  });
  const setSettings = (patch: Partial<GenerationSettings>) =>
    setPick({ ...pick, settings: { ...settings, ...patch } });

  // What the Generate button checks, so Enter cannot send what it would not.
  const blocked = prompt.trim() === "" || !estimate.ok || misfits.length > 0;
  const submit = async () => {
    if (blocked) return;
    await oneAtATime(sending, setPending, send);
  };
  const send = async () => {
    setRefused(null);
    // The prompt and its references are cleared only once the request is
    // taken: a refusal (over budget, a misfit) leaves them to be fixed, a
    // reload in between keeps them.
    const sent = await submitKept(promptHandle, (text) =>
      submitKept(referencesHandle, (refs) =>
        postRequest(fetchEndpoint, setRefused, {
          prompt: text.trim(),
          model: model.id,
          settings,
          ...(refs.length === 0
            ? {}
            : { references: refs.map(toImageReference) }),
        }),
      ),
    );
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
        {references.length === 0 ? null : (
          <References
            references={references}
            onRemove={(id) =>
              setReferences((list) => list.filter((r) => r.id !== id))
            }
            misfit={misfits[0] ?? null}
          />
        )}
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
          <ReferencePill
            room={
              Math.min(model.maxReferences, MAX_IMAGE_REFERENCES) -
              references.length
            }
            takesNone={model.maxReferences === 0}
            onUploaded={addReference}
          />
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
            disabled={blocked || pending}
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
 * Post a request: taken (its id), or refused (the reason shown, nothing
 * cleared). Outside the component: the React Compiler cannot compile a
 * try/catch holding value blocks.
 */
async function postRequest(
  fetchEndpoint: FetchEndpoint,
  setRefused: (reason: string) => void,
  body: {
    prompt: string;
    model: ImageModelId;
    settings: GenerationSettings;
    references?: ImageReference[];
  },
): Promise<{ ok: true; requestId: string } | { ok: false }> {
  try {
    const { requestId } = await fetchEndpoint(
      createImageRequestEndpoint,
      {},
      { body },
    );
    return { ok: true, requestId };
  } catch (err) {
    if (!(err instanceof EndpointError)) throw err;
    setRefused(getEndpointErrorMessage(err));
    return { ok: false };
  }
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

/** The images the next request starts from, each removable. */
function References({
  references,
  onRemove,
  misfit,
}: {
  references: readonly DraftReference[];
  onRemove: (id: string) => void;
  misfit: string | null;
}): ReactNode {
  return (
    <Stack gap="2xs" className="studio-composer-references">
      <Cluster gap="xs" role="list" aria-label="Reference images">
        {references.map((r, i) => (
          <Line key={r.id} role="listitem" className="gap-2xs">
            <SmallPicture reference={toImageReference(r)} />
            <IconButton
              icon={removeIcon}
              label={`Remove reference ${i + 1}${r.kind === "attachment" ? ` (${r.name})` : ""}`}
              onClick={() => onRemove(r.id)}
            />
          </Line>
        ))}
      </Cluster>
      {misfit === null ? null : (
        <Text variant="caption" tone="destructive">
          Not with this model: {misfit}.
        </Text>
      )}
    </Stack>
  );
}

/**
 * Add a reference image: upload one (pick, drop or paste in the popover).
 * A picture already made is added from its tile (Use as reference).
 */
function ReferencePill({
  room,
  takesNone,
  onUploaded,
}: {
  room: number;
  takesNone: boolean;
  onUploaded: (reference: DraftReference) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const label = takesNone
    ? "This model takes no reference images"
    : room <= 0
      ? "No room for another reference image"
      : "Add a reference image";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            aria-label={label}
            tooltip={label}
            tooltipSide="top"
            disabled={takesNone || room <= 0}
            className="text-muted-foreground"
          />
        }
      >
        <Icon icon={referenceIcon} />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" padding="panel">
        <Stack gap="xs">
          <UploadDropzone
            accept="image/*"
            label="Add a reference image"
            icon={referenceIcon}
            multiple={room > 1}
            maxFiles={room}
            focus={{ owner: "self" }}
            // Each file of a batch as it lands; the popover stays open so
            // the batch's progress and any refusal stay shown.
            onUploaded={(res) =>
              onUploaded(attachmentReference(res.id, res.filename))
            }
          />
          <Text variant="caption" tone="muted">
            Or use a picture of the gallery: Use as reference on its tile.
          </Text>
        </Stack>
      </PopoverContent>
    </Popover>
  );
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
