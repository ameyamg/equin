import type { ReactNode } from "react";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Rigid } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { NewTabButton } from "@plugins/primitives/plugins/link-gesture/plugins/new-tab/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import {
  clearMailParcel,
  undoClearMailParcel,
  parcelState,
  type MailParcelRow,
  type ParcelTodo,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { CopyCode } from "@plugins/apps/plugins/mail/plugins/facts/web";
import type { MailHostProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { ParcelMails } from "./parcel-mails";
import { ParcelSuspiciousSenders } from "./suspicious";
import { PARCEL_LEAD_WIDTH, parcelTone } from "./parcel-row";

const mapIcon = symbol("map");
const clearIcon = symbol("close");

function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/** A code beside its Copy (the prototype's `.pdet .code`). */
function CodeChip({
  label,
  code,
}: {
  label?: string;
  code: string;
}): ReactNode {
  return (
    <Line className="h-7 gap-sm rounded-md bg-muted pr-2xs pl-smd">
      {label === undefined ? null : (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      )}
      <Text variant="code" className="font-semibold tracking-widest select-all">
        {code}
      </Text>
      <CopyCode code={code} />
    </Line>
  );
}

/** What the parcel waits on the user for, as a button: Directions to its pickup point, else its mail's own link. */
function TodoButton({
  parcel,
  todo,
}: {
  parcel: MailParcelRow;
  todo: ParcelTodo;
}): ReactNode {
  const { pickup, todoUrl } = parcel.detail;
  if (todo.kind === "pickup") {
    if (pickup === null) return null;
    return (
      <NewTabButton
        variant="default"
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pickup.place)}`}
      >
        <Icon icon={mapIcon} />
        Directions
      </NewTabButton>
    );
  }
  if (todoUrl === null) return null;
  const label = {
    slot: "Choose a slot",
    pay: "Pay",
    confirm: "Confirm receipt",
  }[todo.kind];
  return (
    <NewTabButton variant="default" href={todoUrl}>
      {label}
      <Text variant="caption" tone="faint">
        {hostOf(todoUrl)}
      </Text>
    </NewTabButton>
  );
}

/**
 * A parcel opened in place (the prototype's `parcelDetail`): its pickup
 * place, its pickup code with Copy, what it waits on the user for, Track on
 * the carrier's site with the tracking number and Copy, Clear (any
 * parcel, delivered or not), its note — and first, each sender Mail could
 * not confirm with Sender is genuine; then its mails, each the row an open bundle shows
 * with the step it told (`ParcelMails`), opening in the reader.
 */
export function ParcelDetail({
  parcel,
  now,
  host,
}: {
  parcel: MailParcelRow;
  now: Date;
  host: Pick<MailHostProps, "mailboxes" | "openThreadId" | "threadLink">;
}): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const state = parcelState(parcel, now);
  const { pickup, trackUrl, note } = parcel.detail;
  const failed = (err: unknown) =>
    toast({
      type: "mail-parcel-clear-failed",
      title: "Mail could not clear that parcel",
      description: err instanceof Error ? err.message : String(err),
      category: "other",
      variant: "error",
    });
  const clear = () =>
    fetchEndpoint(clearMailParcel, {}, { body: { parcelId: parcel.id } }).then(
      ({ undo }) => {
        toast({
          type: "mail-parcel-clear",
          title: `Cleared ${parcel.item}`,
          description: "",
          category: "confirmations",
          replaces: "mail-parcel-clear",
          liveAction: {
            label: "Undo",
            onClick: () => {
              fetchEndpoint(undoClearMailParcel, {}, { body: undo }).catch(
                failed,
              );
            },
          },
        });
      },
      failed,
    );
  const actions = [
    pickup !== null && pickup.code !== null ? (
      <CodeChip key="code" label="Pickup code" code={pickup.code} />
    ) : null,
    state.todo !== null ? (
      <TodoButton key="todo" parcel={parcel} todo={state.todo} />
    ) : null,
    trackUrl !== null ? (
      <NewTabButton key="track" variant="outline" href={trackUrl}>
        Track on {hostOf(trackUrl)}
      </NewTabButton>
    ) : null,
    parcel.tracking !== null ? (
      <CodeChip key="tracking" code={parcel.tracking} />
    ) : null,
    // Any parcel clears, not only a delivered one: a parcel stuck with no
    // news (lost, cancelled, delivered unannounced) would otherwise wait out
    // its 90 days.
    <Button key="clear" variant="ghost" onClick={clear}>
      <Icon icon={clearIcon} />
      Clear
    </Button>,
  ].filter((a) => a !== null);
  return (
    <Stack gap="sm" className="pb-sm">
      {/* Under the row's item, past its lead tile (the prototype's `.pdet-a`). */}
      {pickup !== null || actions.length > 0 || note !== null ? (
        <Stack direction="row" gap="sm">
          <Rigid className={PARCEL_LEAD_WIDTH} />
          <Fill>
            <Stack gap="md">
              <ParcelSuspiciousSenders parcel={parcel} />
              {pickup !== null ? (
                <Line className="gap-sm">
                  <Icon
                    icon={mapIcon}
                    className="size-3.5 text-muted-foreground"
                  />
                  <Text variant="caption" tone="muted">
                    {pickup.place}
                  </Text>
                </Line>
              ) : null}
              {actions.length > 0 ? (
                <Cluster gap="sm">{actions}</Cluster>
              ) : null}
              {note !== null ? (
                <Text variant="caption" tone="faint">
                  {note}
                </Text>
              ) : null}
            </Stack>
          </Fill>
        </Stack>
      ) : null}
      {/* Its mails, as an open bundle's: thread rows of the list's own width. */}
      <ParcelMails parcel={parcel} tone={parcelTone(parcel, now)} host={host} />
    </Stack>
  );
}
