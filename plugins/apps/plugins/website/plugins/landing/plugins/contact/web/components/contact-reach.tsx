import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  FoldSwap,
  useCollapsible,
} from "@plugins/primitives/plugins/collapsible/web";
import { currentRoutePath } from "@plugins/primitives/plugins/pane/web";
import {
  revealElement,
  focusElement,
} from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { fillClasses } from "@plugins/primitives/plugins/css/plugins/fill/web";
import {
  Button,
  Input,
  Textarea,
  cn,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  EndpointError,
  getEndpointErrorMessage,
} from "@plugins/infra/plugins/endpoints/web";
import type { SiteMessageBody } from "@plugins/apps/plugins/deploy/plugins/site-messages/plugins/intake/core";
import { useSendSiteMessage } from "@plugins/apps/plugins/deploy/plugins/site-messages/plugins/intake/web";
import { useSubscribe } from "@plugins/apps/plugins/deploy/plugins/site-subscribers/plugins/intake/web";
import { track } from "@plugins/apps/plugins/deploy/plugins/analytics/plugins/collect/web";
import { WebsiteArrow } from "@plugins/apps/plugins/website/plugins/shell/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  keptField,
  transient,
} from "@plugins/primitives/plugins/kept-state/core";
import {
  defineKept,
  useKept,
} from "@plugins/primitives/plugins/kept-state/web";
import { z } from "zod";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { retryWaitText } from "@plugins/apps/plugins/deploy/plugins/visitor-guard/core";
import {
  EMPTY_DRAFT,
  canSend,
  messageBody,
  phaseAfter,
  subscribeBodyFor,
  updatesAfter,
  type ContactDraft,
  type ContactPhase,
  type UpdatesOutcome,
} from "../internal/draft";

const checkIcon = symbol("check");

/** The one contact form there is: what its work is filed under. */
const CONTACT_SUBJECT = "contact";
const contactDraft = defineKept({
  owner: "website.contact.draft",
  label: "Contact messages",
  tier: "work",
  stamp: "1dp5sya7nfy",
  cap: "16 KB",
  schema: z.object({ message: z.string(), email: z.string() }),
});

const COMPOSING: ContactPhase = { kind: "compose", notice: null };
const NOT_ASKED: UpdatesOutcome = { kind: "not-asked" };

/**
 * Scroll just enough to show the form's action (and, through its scroll
 * margin, the card's bottom edge under it): the card ends the page, so a
 * grown card would otherwise hide Send below the fold — on open, and when a
 * notice pushes it down.
 */
function revealAction(el: HTMLElement | null): void {
  revealElement(el, { block: "nearest", behavior: "smooth" });
}

/**
 * "Get in touch", and the message form it grows into — in place, inside the
 * card. The button swaps with the form (one `FoldSwap`, so only the card's
 * bottom edge moves, and only one way), and once the form has settled the page
 * scrolls just enough to bring Send into view.
 *
 * The draft survives Cancel / Esc; a message is never lost silently — a
 * refusal or a failed request is said inline with the text kept.
 *
 * "Send me product updates and news", ticked, signs the reply address up once
 * the message has landed (Send pends through both); the sent note says
 * whether that worked — the message was sent either way.
 */
export function ContactReach() {
  const sendSiteMessage = useSendSiteMessage();
  const subscribe = useSubscribe();
  const [open, setOpen] = useState(false);
  // The message and the address are the visitor's work, kept across a reload
  // until the server takes them; the honeypot is a bot's, never kept.
  const kept = useKept(
    contactDraft,
    { message: EMPTY_DRAFT.message, email: EMPTY_DRAFT.email },
    { subject: CONTACT_SUBJECT },
  );
  const [written, , clearWritten] = kept;
  const [honeypot, setHoneypot] = useState(EMPTY_DRAFT.honeypot);
  const draft: ContactDraft = { ...written, honeypot };
  const [phase, setPhase] = useState<ContactPhase>(COMPOSING);
  // Who the last thank-you named — kept past "Send another", so the note
  // still reads right while it folds away.
  const [sentTo, setSentTo] = useState("");
  /** The product-updates box: asked only when the message is sent. */
  const [wantsUpdates, setWantsUpdates] = useState(false);
  const [updates, setUpdates] = useState<UpdatesOutcome>(NOT_ASKED);
  /** When the form (or "Send another") opened — the server's pace check reads it. */
  const openedAt = useRef(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  /** Close happened from inside the form: focus goes back to the trigger. */
  const returnFocus = useRef(false);

  useEffect(() => {
    if (open) {
      focusElement(messageRef.current, { reveal: false });
    } else if (returnFocus.current) {
      returnFocus.current = false;
      focusElement(triggerRef.current, { reveal: false });
    }
  }, [open]);

  const revealSend = () => revealAction(sendRef.current);

  const notice = phase.kind === "compose" ? phase.notice : null;
  useEffect(() => {
    if (notice !== null) revealAction(sendRef.current);
  }, [notice]);

  const openForm = () => {
    openedAt.current = performance.now();
    setPhase(COMPOSING);
    setOpen(true);
  };

  const close = () => {
    returnFocus.current = true;
    setOpen(false);
  };

  const sendAnother = () => {
    openedAt.current = performance.now();
    setPhase(COMPOSING);
    focusElement(messageRef.current, { reveal: false });
  };

  // Returned to `Button`, which pends while it runs.
  // The click's own timestamp (the clock `performance.now()` reads): ⌘↵
  // clicks the button too, so every send has one.
  const send = async (e: { timeStamp: number }) => {
    const body = messageBody(
      draft,
      e.timeStamp - openedAt.current,
      // `location.host`: the gateway rewrites the Host header the server sees.
      { host: window.location.host, page: currentRoutePath() },
    );
    const outcome = await deliver(
      sendSiteMessage,
      subscribe,
      body,
      wantsUpdates,
    );
    if (outcome.kind === "error") {
      // No answer (offline) or a refusal: said inline, the text kept.
      setPhase({
        kind: "compose",
        notice: { kind: "error", message: outcome.message },
      });
      return;
    }
    if (outcome.response.kind === "sent") {
      setUpdates(outcome.updates);
      setSentTo(body.replyTo);
      clearWritten();
      setHoneypot(EMPTY_DRAFT.honeypot);
      setWantsUpdates(false);
    }
    setPhase(phaseAfter(outcome.response, body.replyTo));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      // Through the button, so ⌘↵ pends it exactly like a click (and does
      // nothing while it is disabled).
      sendRef.current?.click();
    }
  };

  const ready = canSend(draft);

  // "Get in touch" is the form's trigger: its `aria-controls` names the
  // form's fold, so a close folds the form away under the button (the
  // fold's anchor) rather than under whatever precedes it.
  const reach = useCollapsible({
    open,
    onOpenChange: (next) => (next ? openForm() : close()),
  });

  return (
    <div className="w-full">
      <FoldSwap
        {...reach.contentProps}
        onOpened={revealSend}
        closed={
          <Button
            ref={triggerRef}
            variant="secondary"
            className="font-semibold"
            {...reach.triggerControlProps}
          >
            Get in touch
            <WebsiteArrow />
          </Button>
        }
      >
        {/* Not a native submit: Send and ⌘↵ both go through the Button's
            click, so both pend it. */}
        <form
          role="group"
          aria-label="Get in touch"
          onSubmit={(e) => e.preventDefault()}
          onKeyDown={onKeyDown}
          noValidate
        >
          {/* The form and its confirmation are two states of one flow, not
              content a reader opens: a static render writes only the one
              the flow is in. */}
          <FoldSwap
            open={phase.kind === "sent"}
            kind="state"
            closed={
              <Stack gap="sm">
                <Textarea
                  ref={messageRef}
                  name="message"
                  aria-label="Message"
                  placeholder="What would you like to talk about?"
                  rows={5}
                  keep={keptField(kept, "message")}
                />
                <Input
                  type="email"
                  name="email"
                  aria-label="Your email"
                  autoComplete="email"
                  placeholder="Your email, so we can reply"
                  keep={keptField(kept, "email")}
                />
                {/* The honeypot: invisible, unreachable by keyboard, hidden from
                    assistive tech. Only a bot filling every input finds it. */}
                <div aria-hidden className="sr-only">
                  <Input
                    bare
                    keep={transient("honeypot: only a bot fills it")}
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>
                {notice && (
                  <Text
                    as="p"
                    variant="caption"
                    tone={notice.kind === "error" ? "destructive" : "muted"}
                    role="alert"
                  >
                    {notice.kind === "rate-limited"
                      ? `You've sent several messages in a short while. Please try again in ${retryWaitText(notice.retryAfterS)}.`
                      : notice.message}
                  </Text>
                )}
                <Stack direction="row" gap="lg" align="center">
                  {/* The sanctioned native checkbox (see fields/bool filter);
                      the label takes the row's slack, so the buttons stay at
                      its end. */}
                  <Stack
                    as="label"
                    direction="row"
                    gap="sm"
                    align="center"
                    className={cn(fillClasses("x"), "select-none")}
                  >
                    <input
                      type="checkbox"
                      name="updates"
                      checked={wantsUpdates}
                      onChange={(e) => setWantsUpdates(e.target.checked)}
                      className={cn(rigidClass(), "accent-primary size-4")}
                    />
                    <Text variant="caption" tone="muted">
                      Send me product updates and news
                    </Text>
                  </Stack>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-muted-foreground hover:text-foreground"
                    onClick={close}
                  >
                    Cancel
                  </Button>
                  <Button
                    ref={sendRef}
                    type="button"
                    variant="secondary"
                    // Revealing Send also brings the card's bottom padding up.
                    className="scroll-mb-12 font-semibold"
                    disabled={!ready}
                    onClick={send}
                  >
                    Send
                    <WebsiteArrow />
                  </Button>
                </Stack>
              </Stack>
            }
          >
            <SentNote
              replyTo={sentTo}
              updates={updates}
              onAnother={sendAnother}
            />
          </FoldSwap>
        </form>
      </FoldSwap>
    </div>
  );
}

function SentNote({
  replyTo,
  updates,
  onAnother,
}: {
  replyTo: string;
  updates: UpdatesOutcome;
  onAnother: () => void;
}) {
  return (
    <Stack direction="row" gap="md" align="start" role="status">
      <Center
        as="span"
        className={cn(
          rigidClass(),
          "size-7 rounded-full bg-success/15 text-success",
        )}
      >
        <Icon icon={checkIcon} />
      </Center>
      <Stack gap="2xs" align="start">
        <Text as="p" variant="body" className="font-semibold">
          Message sent
        </Text>
        <Text as="p" variant="body" tone="muted">
          Thanks — a copy is on its way to {replyTo}, and we'll reply there.
          {updates.kind === "subscribed" &&
            " You're also subscribed to product updates and news."}
        </Text>
        {updates.kind === "failed" && (
          <Text as="p" variant="caption" tone="destructive" role="alert">
            {updates.message}
          </Text>
        )}
        <Button
          type="button"
          variant="link"
          aspect="inline"
          className="text-muted-foreground underline decoration-foreground/25 underline-offset-[3px] hover:text-foreground hover:decoration-current"
          onClick={onAnother}
        >
          Send another
        </Button>
      </Stack>
    </Stack>
  );
}

type SendMessage = ReturnType<typeof useSendSiteMessage>;
type Subscribe = ReturnType<typeof useSubscribe>;

/** What one Send came to: the intake's answer (and, for a ticked box, the
 *  signup's), or a send that got no answer / a refusal, worded for the form. */
type DeliverOutcome =
  | {
      kind: "answered";
      response: Awaited<ReturnType<SendMessage>>;
      updates: UpdatesOutcome;
    }
  | { kind: "error"; message: string };

/**
 * Sends the message, then — once it landed and the box is ticked — signs the
 * reply address up. Module-level, not in the component: the React Compiler
 * does not compile a component holding a try/catch with value blocks.
 */
async function deliver(
  sendSiteMessage: SendMessage,
  subscribe: Subscribe,
  body: SiteMessageBody,
  wantsUpdates: boolean,
): Promise<DeliverOutcome> {
  let response: Awaited<ReturnType<SendMessage>>;
  try {
    response = await sendSiteMessage(body);
  } catch (err) {
    if (!(err instanceof EndpointError || err instanceof TypeError)) throw err;
    return {
      kind: "error",
      message:
        err instanceof TypeError
          ? "The message could not be sent — check your connection and try again."
          : `The message could not be sent (${getEndpointErrorMessage(err)}). Try again, or write to the address above.`,
    };
  }
  const updates =
    response.kind === "sent" && wantsUpdates
      ? await subscribeAfterSend(subscribe, body)
      : NOT_ASKED;
  return { kind: "answered", response, updates };
}

/** The ticked box's signup, after the message landed: never throws for a
 *  signup that did not land — the message was sent, so that is said in the
 *  note instead. */
async function subscribeAfterSend(
  subscribe: Subscribe,
  body: SiteMessageBody,
): Promise<UpdatesOutcome> {
  try {
    const outcome = updatesAfter(await subscribe(subscribeBodyFor(body)));
    if (outcome.kind === "subscribed") track("contact_subscribe");
    return outcome;
  } catch (err) {
    if (!(err instanceof EndpointError || err instanceof TypeError)) throw err;
    return {
      kind: "failed",
      message:
        "We couldn't add you to product updates just now — your message was sent. You can subscribe from the field at the bottom of the page.",
    };
  }
}
