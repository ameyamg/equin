import { useMemo, type ReactNode } from "react";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  Button,
  cn,
  ControlSizeProvider,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { useNow } from "@plugins/primitives/plugins/relative-time/web";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import { NewTabButton } from "@plugins/primitives/plugins/link-gesture/plugins/new-tab/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  inPersonPlace,
  type MailFact,
  type MailFactLink,
  type MailLinkAction,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  calendarEntryOf,
  deliveryStepsOf,
  dayText,
  googleCalendarUrlOf,
  money,
  timeLeft,
  whenText,
} from "../../core";
import { CopyCode } from "./fact-marks";
import { MailFactCard, type FactCardPlace } from "../slots";

const mapIcon = symbol("map");
const truckIcon = symbol("local-shipping");
const coinIcon = symbol("payments");
const shieldIcon = symbol("shield");
const gitIcon = symbol("merge");

/** What a card's link does, as its button says it. */
const LINK_LABEL: Record<MailLinkAction, string> = {
  join: "Join",
  track: "Track",
  open: "Open",
  book: "Book",
  manage: "Manage",
  check: "Check activity",
};

/** The message's own link for `action`, else for one of `fallbacks` (the model picked them from the mail's links). */
function linkOf(
  links: readonly MailFactLink[],
  action: MailLinkAction,
  ...fallbacks: MailLinkAction[]
): MailFactLink | null {
  for (const a of [action, ...fallbacks]) {
    const l = links.find((x) => x.action === a);
    if (l !== undefined) return l;
  }
  return null;
}

function domainOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/**
 * A card's link, opened in a new browser tab — the mail's own URL, its
 * domain beside the words (design §1: a link is shown with its domain).
 */
function LinkButton({
  link,
  label,
  solid = false,
}: {
  link: MailFactLink;
  label: string;
  solid?: boolean;
}): ReactNode {
  return (
    <NewTabButton href={link.url} variant={solid ? "default" : "outline"}>
      {label}
      <Text variant="caption" tone="faint">
        {domainOf(link.url)}
      </Text>
    </NewTabButton>
  );
}

/** "Add to calendar" / "Add a reminder": Google Calendar's prefilled new event, in a new tab — saved there by the user. */
function CalendarButton({
  fact,
  label,
}: {
  fact: MailFact;
  label: string;
}): ReactNode {
  const entry = calendarEntryOf(fact);
  if (entry === null) return null;
  return (
    <NewTabButton href={googleCalendarUrlOf(entry)}>
      {label}
      <Text variant="caption" tone="faint">
        Google Calendar
      </Text>
    </NewTabButton>
  );
}

/** The card's lead: a tinted glyph, or a date tile. */
function Glyph({ icon, tone }: { icon: IconRef; tone: string }): ReactNode {
  return (
    <Center
      axis="both"
      aria-hidden
      className={cn("size-8 rounded-lg", rigidClass())}
      style={{
        color: tone,
        background: `color-mix(in srgb, ${tone} 20%, transparent)`,
      }}
    >
      <Icon icon={icon} className="size-4" />
    </Center>
  );
}

function DateTile({ at, now }: { at: Date; now: Date }): ReactNode {
  const fmt = useDateFormatter();
  const days = Math.round(
    (new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86_400_000,
  );
  const today = days === 0;
  return (
    <Stack
      gap="none"
      align="center"
      aria-hidden
      className={cn("w-8.5", rigidClass())}
    >
      <Text
        variant="eyebrow"
        className={today ? "text-primary-text" : "text-faint-foreground"}
      >
        {days > 13
          ? fmt.date(at, { day: false, year: "never" })
          : fmt.weekday(at, "short")}
      </Text>
      <Text
        variant="title"
        className={cn("tabular-nums", today && "text-primary-text")}
      >
        {at.getDate()}
      </Text>
    </Stack>
  );
}

/** The card's frame (the prototype's `.smart`): a raised box with a hairline. */
function Frame({
  children,
  warn = false,
}: {
  children: ReactNode;
  warn?: boolean;
}): ReactNode {
  return (
    <ControlSizeProvider size="sm">
      <Stack
        gap="md"
        className={cn(
          "rounded-lg bg-card p-md inset-ring",
          warn ? "inset-ring-warning/40" : "inset-ring-border",
        )}
      >
        {children}
      </Stack>
    </ControlSizeProvider>
  );
}

/** The card's one line: lead, words, actions. */
function Body({
  lead,
  title,
  lines,
  buttons,
}: {
  lead: ReactNode;
  title: ReactNode;
  lines: readonly (string | null)[];
  buttons: ReactNode;
}): ReactNode {
  const shown = lines.filter((l): l is string => l !== null && l !== "");
  return (
    <Cluster gap="md" align="center">
      {lead}
      <Fill className="min-w-42">
        <Stack gap="none">
          {title}
          {shown.map((l, i) => (
            <Text
              key={i}
              variant="caption"
              tone={i === 0 ? "muted" : "faint"}
              className="break-words"
            >
              {l}
            </Text>
          ))}
        </Stack>
      </Fill>
      <Line className="gap-xsm">{buttons}</Line>
    </Cluster>
  );
}

const Title = ({ children }: { children: ReactNode }) => (
  <Text variant="label" className="font-semibold">
    {children}
  </Text>
);

const PR_STATE: Record<Extract<MailFact, { kind: "pr" }>["state"], string> = {
  open: "Open",
  changes: "Changes requested",
  approved: "Approved",
  merged: "Merged",
  closed: "Closed",
};

/**
 * The reader's one card (Mail v2 design §4, the prototype's `smartCard`):
 * the fact pulled out of the thread's newest sorted message, at the top of
 * the thread, with its action — an invitation or booking (Add to calendar,
 * Directions), an offer (its price and deadline, Book), a delivery (its
 * steps, Track), a code (Copy, while it works), a bill or renewal (Open /
 * Manage), a deadline (Add a reminder), a security alert (It was me — the
 * user's own Done — and Check activity), a pull request (its state, Open
 * on GitHub). A link is always the message's own (picked by the model from
 * the mail's links, never typed), shown with its domain. A receipt has no
 * card. Nothing here marks anything Done by itself.
 */
export function FactCard({
  fact,
  links,
  onDone,
  place,
}: {
  fact: MailFact;
  links: readonly MailFactLink[];
  /** The user's Done on the thread ("It was me"); absent: not in the Inbox. */
  onDone?: () => void;
  /** Where it is drawn (the reader): what another plugin's extra reads (`MailFactCard.Extra`). Absent: none. */
  place?: FactCardPlace;
}): ReactNode {
  const fmt = useDateFormatter();
  const nowMs = useNow(fact.kind === "code" ? 15_000 : 600_000);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  switch (fact.kind) {
    case "code": {
      const expired =
        fact.expiresAt !== undefined && new Date(fact.expiresAt) <= now;
      if (expired) return null;
      return (
        <Frame>
          <Body
            lead={null}
            title={
              <Text
                variant="display"
                className="font-mono tracking-widest select-all"
              >
                {fact.code}
              </Text>
            }
            lines={[
              fact.expiresAt === undefined
                ? null
                : `Expires: ${timeLeft(new Date(fact.expiresAt), now, fmt)}`,
            ]}
            buttons={<CopyCode code={fact.code} solid />}
          />
        </Frame>
      );
    }
    case "event":
    case "booking": {
      const balance =
        fact.kind === "booking" && fact.balanceDue !== undefined
          ? `${money(fact.balanceDue.amount)} due ${dayText(new Date(fact.balanceDue.dueAt), now, fmt)}`
          : null;
      const note = fact.kind === "booking" ? (fact.note ?? null) : null;
      const organizer =
        fact.kind === "event" && fact.organizer !== undefined
          ? `Organized by ${fact.organizer}`
          : null;
      // A sort stored before a video call stopped being a place ("Google
      // Meet") still holds one: never a Directions search for it.
      const place =
        fact.place === undefined ? undefined : inPersonPlace(fact.place);
      const join = linkOf(links, "join");
      return (
        <Frame>
          <Body
            lead={<DateTile at={new Date(fact.startsAt)} now={now} />}
            title={<Title>{fact.title}</Title>}
            lines={[
              [whenText(fact, now, fmt), place].filter(Boolean).join(" · "),
              [balance, note, organizer].filter(Boolean).join(" · "),
            ]}
            buttons={
              <>
                {join === null ? null : (
                  <LinkButton link={join} label="Join" solid />
                )}
                <CalendarButton fact={fact} label="Add to calendar" />
                {place !== undefined ? (
                  <IconButton
                    icon={mapIcon}
                    label="Directions"
                    render={
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                  />
                ) : null}
              </>
            }
          />
        </Frame>
      );
    }
    case "offer": {
      const book = linkOf(links, "book", "open");
      return (
        <Frame>
          <Body
            lead={
              fact.startsAt !== undefined ? (
                <DateTile at={new Date(fact.startsAt)} now={now} />
              ) : null
            }
            title={<Title>{fact.title}</Title>}
            lines={[
              [
                fact.startsAt === undefined
                  ? null
                  : dayText(new Date(fact.startsAt), now, fmt),
                fact.place ?? null,
              ]
                .filter(Boolean)
                .join(" · "),
              [fact.price, fact.deadline].filter(Boolean).join(" · "),
            ]}
            buttons={
              book === null ? null : (
                <LinkButton link={book} label="Book" solid />
              )
            }
          />
        </Frame>
      );
    }
    case "delivery": {
      const track = linkOf(links, "track", "open");
      const steps = deliveryStepsOf(fact.pickup !== undefined);
      return (
        <Frame>
          <Body
            lead={<Glyph icon={truckIcon} tone="var(--categorical-3)" />}
            title={<Title>{fact.item}</Title>}
            lines={[
              [
                fact.step >= 4
                  ? steps[3]
                  : fact.eta !== undefined
                    ? `Arrives ${dayText(new Date(fact.eta), now, fmt)}`
                    : steps[fact.step - 1],
                fact.carrier ?? null,
                fact.paid === undefined ? null : money(fact.paid),
              ]
                .filter(Boolean)
                .join(" · "),
            ]}
            buttons={
              track === null ? null : <LinkButton link={track} label="Track" />
            }
          />
          {/* The four steps (the prototype's `.stepl`), the reached ones lit. */}
          <Line className="gap-xsm" aria-label={steps[fact.step - 1]}>
            {steps.map((label, i) => (
              <Fill key={label}>
                <Stack gap="xsm">
                  <span
                    aria-hidden
                    className={cn(
                      "h-1 rounded-full",
                      i < fact.step ? "bg-categorical-3" : "bg-border",
                    )}
                  />
                  <Text
                    variant="caption"
                    tone={i < fact.step ? "muted" : "faint"}
                  >
                    {label}
                  </Text>
                </Stack>
              </Fill>
            ))}
          </Line>
          {place === undefined ? null : (
            <MailFactCard.Extra.Dispatch {...place} fact={fact} />
          )}
        </Frame>
      );
    }
    case "bill":
    case "renewal": {
      const link =
        fact.kind === "renewal"
          ? linkOf(links, "manage", "open")
          : linkOf(links, "open", "manage");
      const when =
        fact.kind === "renewal"
          ? `renews ${dayText(new Date(fact.renewsAt), now, fmt)}`
          : fact.autopay
            ? "paid by direct debit"
            : fact.dueAt === undefined
              ? null
              : `due ${dayText(new Date(fact.dueAt), now, fmt)}`;
      return (
        <Frame>
          <Body
            lead={<Glyph icon={coinIcon} tone="var(--chart-4)" />}
            title={
              fact.amount === undefined ? (
                <Title>{fact.title}</Title>
              ) : (
                <Text variant="title" className="tabular-nums">
                  {money(fact.amount)}
                </Text>
              )
            }
            lines={[
              [fact.amount === undefined ? null : fact.title, when]
                .filter(Boolean)
                .join(" · "),
            ]}
            buttons={
              link === null ? null : (
                <LinkButton
                  link={link}
                  label={fact.kind === "renewal" ? "Manage" : "Open"}
                />
              )
            }
          />
        </Frame>
      );
    }
    case "deadline":
      return (
        <Frame>
          <Body
            lead={<DateTile at={new Date(fact.dueAt)} now={now} />}
            title={<Title>{fact.title}</Title>}
            lines={[
              `By ${fmt.dateTime(new Date(fact.dueAt), { weekday: "short", now })}`,
            ]}
            buttons={<CalendarButton fact={fact} label="Add a reminder" />}
          />
        </Frame>
      );
    case "alert": {
      const check = linkOf(links, "check", "open", "manage");
      return (
        <Frame warn>
          <Body
            lead={<Glyph icon={shieldIcon} tone="var(--warning)" />}
            title={<Title>{fact.title}</Title>}
            lines={[fact.text]}
            buttons={
              <>
                {onDone !== undefined ? (
                  <Button variant="outline" onClick={onDone}>
                    It was me
                  </Button>
                ) : null}
                {check === null ? null : (
                  <LinkButton link={check} label={LINK_LABEL.check} solid />
                )}
              </>
            }
          />
        </Frame>
      );
    }
    case "pr": {
      const open = linkOf(links, "open");
      return (
        <Frame>
          <Body
            lead={<Glyph icon={gitIcon} tone="var(--chart-3)" />}
            title={
              <Title>
                {fact.repo} #{fact.number}
              </Title>
            }
            lines={[fact.title]}
            buttons={
              <>
                <Text
                  variant="caption"
                  tone="muted"
                  className="whitespace-nowrap"
                >
                  {fact.isIssue && fact.state === "open"
                    ? "Issue open"
                    : PR_STATE[fact.state]}
                </Text>
                {open === null ? null : (
                  <LinkButton link={open} label="Open on GitHub" />
                )}
              </>
            }
          />
        </Frame>
      );
    }
    case "receipt":
      return null;
  }
}
