import type { ReactNode } from "react";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Rigid } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  FirstLine,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import {
  mailUntrackedDeliveries,
  trustMailSender,
  undoTrustMailSender,
  type UntrackedDelivery,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

const warnIcon = symbol("warning");
const verifiedIcon = symbol("check-circle");

const NONE: readonly UntrackedDelivery[] = [];

/**
 * The suspicious delivery mails (`mail.deliveries-untracked`), read live:
 * none while not known yet — nothing is said until there is one.
 */
export function useUntrackedDeliveries(): readonly UntrackedDelivery[] {
  const read = useLive(mailUntrackedDeliveries);
  return foldResource(read, {
    loading: () => NONE,
    error: () => NONE,
    ready: (d) => d.mails,
  });
}

/** Who sent it, as the user checks it: the address, else the name; null: its thread is not loaded. */
function senderOf(mail: UntrackedDelivery): string | null {
  return mail.address ?? mail.from;
}

/** Why it is not tracked, in a few words. */
function whyUntracked(mail: UntrackedDelivery): string {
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
function TrustSenderButton({ mail }: { mail: UntrackedDelivery }): ReactNode {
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
 * Deliveries' footnote (the prototype's `.pfoot`): every delivery mail not
 * tracked — its subject, who sent it and who it claims to be — each with
 * Open and Sender is genuine. Nothing while there is none.
 */
export function UntrackedNote({
  threadLink,
}: {
  threadLink: (threadId: string) => Activation;
}): ReactNode {
  const mails = useUntrackedDeliveries();
  if (mails.length === 0) return null;
  return (
    <Stack gap="sm" className="py-md">
      <Stack direction="row" gap="sm" align="start">
        <FirstLine variant="caption">
          <Icon icon={warnIcon} className="size-3.5 text-destructive" />
        </FirstLine>
        <Text variant="caption" tone="faint">
          {mails.length === 1
            ? "Not tracked: a delivery mail whose sender may not be who it claims. Open it to check; if the sender is genuine, its parcels are tracked."
            : `Not tracked: ${mails.length} delivery mails whose senders may not be who they claim. Open one to check; if its sender is genuine, its parcels are tracked.`}
        </Text>
      </Stack>
      {mails.map((mail) => (
        <Line key={mail.messageId} className="gap-sm">
          <Rigid className="w-3.5" />
          <Fill>
            <Stack gap="none">
              <Text variant="caption" className="truncate">
                {mail.subject ?? mail.item}
              </Text>
              <Text variant="caption" tone="faint" className="truncate">
                {whyUntracked(mail)}
              </Text>
            </Stack>
          </Fill>
          <Button
            variant="link"
            {...activationProps(threadLink(mail.threadId))}
          >
            Open
          </Button>
          <TrustSenderButton mail={mail} />
        </Line>
      ))}
    </Stack>
  );
}

/**
 * Under a suspicious delivery mail's card in the reader: why Deliveries does
 * not track it, and Sender is genuine.
 */
export function UntrackedCardNote({
  mail,
}: {
  mail: UntrackedDelivery;
}): ReactNode {
  return (
    <Stack gap="sm" align="start" className="border-t border-border pt-smd">
      <Stack direction="row" gap="sm" align="start">
        <FirstLine variant="caption">
          <Icon icon={warnIcon} className="size-3.5 text-destructive" />
        </FirstLine>
        <Text variant="caption" tone="faint">
          Not tracked in Deliveries. {whyUntracked(mail)}
        </Text>
      </Stack>
      <TrustSenderButton mail={mail} />
    </Stack>
  );
}
