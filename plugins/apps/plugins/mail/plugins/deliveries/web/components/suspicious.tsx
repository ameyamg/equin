import type { ReactNode } from "react";
import {
  FirstLine,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import {
  mailSuspiciousDeliveries,
  trustMailSender,
  undoTrustMailSender,
  type MailParcelRow,
  type SuspiciousDelivery,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

const warnIcon = symbol("warning");
const verifiedIcon = symbol("check-circle");

const NONE: readonly SuspiciousDelivery[] = [];

/**
 * The suspicious delivery mails (`mail.deliveries-suspicious`), read live:
 * none while not known yet — nothing is said until there is one.
 */
export function useSuspiciousDeliveries(): readonly SuspiciousDelivery[] {
  const read = useLive(mailSuspiciousDeliveries);
  return foldResource(read, {
    loading: () => NONE,
    error: () => NONE,
    ready: (d) => d.mails,
  });
}

/** Who sent it, as the user checks it: the address, else the name; null: its thread is not loaded. */
function senderOf(mail: SuspiciousDelivery): string | null {
  return mail.address ?? mail.from;
}

/** Why its sender is not confirmed, in a few words. */
function whyUnconfirmed(mail: SuspiciousDelivery): string {
  const claims = mail.claims ?? "the shop or carrier it names";
  const sender = senderOf(mail);
  return sender === null
    ? `Its sender may not be ${claims}; open it to see who sent it.`
    : `From ${sender}, which is not ${claims}'s own address as far as Mail knows.`;
}

/**
 * Sender is genuine: trusts the mail's sender (every delivery mail it sent,
 * past and to come, is tracked), with a toast offering Undo.
 */
function TrustSenderButton({ mail }: { mail: SuspiciousDelivery }): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const failed = (err: unknown) =>
    toast({
      type: "mail-sender-trust-failed",
      title: "Mail could not trust that sender",
      description: err instanceof Error ? err.message : String(err),
      category: "other",
      variant: "error",
    });
  const trust = () =>
    fetchEndpoint(
      trustMailSender,
      {},
      { body: { messageId: mail.messageId } },
    ).then(({ undo }) => {
      toast({
        type: "mail-sender-trust",
        title: `Tracking mail from ${senderOf(mail) ?? "this sender"}`,
        description: "",
        category: "confirmations",
        replaces: "mail-sender-trust",
        liveAction: {
          label: "Undo",
          onClick: () => {
            fetchEndpoint(undoTrustMailSender, {}, { body: undo }).catch(
              failed,
            );
          },
        },
      });
    }, failed);
  return (
    <Button variant="outline" onClick={trust}>
      <Icon icon={verifiedIcon} />
      Sender is genuine
    </Button>
  );
}

/**
 * Its sender, as the warnings tell senders apart: one note per sender. Not
 * known (its thread left the cache): one note per sender it claims to be.
 */
function senderIdOf(mail: SuspiciousDelivery): string {
  return mail.address ?? mail.from ?? `claims:${mail.claims ?? ""}`;
}

/** One warning line: why the sender is not confirmed, and Sender is genuine. */
function SuspiciousLine({
  mail,
  lead,
}: {
  mail: SuspiciousDelivery;
  lead: string;
}): ReactNode {
  return (
    <Stack gap="sm" align="start">
      <Stack direction="row" gap="sm" align="start">
        <FirstLine variant="caption">
          <Icon icon={warnIcon} className="size-3.5 text-destructive" />
        </FirstLine>
        <Text variant="caption" tone="faint">
          {lead} {whyUnconfirmed(mail)}
        </Text>
      </Stack>
      <TrustSenderButton mail={mail} />
    </Stack>
  );
}

/**
 * In an open parcel: one warning per sender Mail could not confirm among
 * its mails, each with Sender is genuine. Nothing when every sender is
 * confirmed (or before the suspicious mails are read).
 */
export function ParcelSuspiciousSenders({
  parcel,
}: {
  parcel: MailParcelRow;
}): ReactNode {
  const all = useSuspiciousDeliveries();
  const ids = new Set(
    parcel.detail.events.filter((e) => e.suspicious).map((e) => e.messageId),
  );
  const bySender = new Map<string, SuspiciousDelivery>();
  for (const m of all)
    if (ids.has(m.messageId) && !bySender.has(senderIdOf(m)))
      bySender.set(senderIdOf(m), m);
  if (bySender.size === 0) return null;
  const lead = parcel.detail.suspicious
    ? "Sender not confirmed."
    : "One of its mails' senders is not confirmed, so it adds no link or to-do here.";
  return (
    <Stack gap="sm">
      {[...bySender.values()].map((m) => (
        <SuspiciousLine key={m.messageId} mail={m} lead={lead} />
      ))}
    </Stack>
  );
}

/**
 * Under a suspicious delivery mail's card in the reader: why its sender is
 * not confirmed, and Sender is genuine.
 */
export function SuspiciousCardNote({
  mail,
}: {
  mail: SuspiciousDelivery;
}): ReactNode {
  return (
    <SuspiciousLine
      mail={mail}
      lead="Mail could not confirm this sender: its links and to-dos are left out of Deliveries."
    />
  );
}
