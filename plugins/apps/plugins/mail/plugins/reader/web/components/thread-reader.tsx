import {
  PaneHeaderBand,
  PaneHeaderBandLine,
} from "@plugins/primitives/plugins/pane/web";
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { initialFolds, isMessageOpen, toggleFold } from "../internal/folds";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  foldResource,
  mapResource,
  ResourceError,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { assetPath } from "@plugins/infra/plugins/endpoints/core";
import { useAssetSrc } from "@plugins/infra/plugins/endpoints/web";
import { SenderAvatar } from "@plugins/apps/plugins/mail/plugins/avatars/web";
import { useTransport } from "@plugins/primitives/plugins/networking/web";
import { InlineFrame } from "@plugins/primitives/plugins/embed/plugins/frame/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import {
  Rigid,
  rigidClass,
} from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import {
  FirstLine,
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import {
  Text,
  textVariantClass,
} from "@plugins/primitives/plugins/css/plugins/text/web";
import { useColorScheme } from "@plugins/primitives/plugins/css/plugins/theme-boundary/web";
import { Placeholder } from "@plugins/primitives/plugins/css/plugins/placeholder/web";
import {
  Button,
  ButtonGroup,
  ControlSizeProvider,
  cn,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { useCopyToClipboard } from "@plugins/primitives/plugins/copy-to-clipboard/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { newTabAnchorProps } from "@plugins/primitives/plugins/link-gesture/plugins/new-tab/web";
import { findBareUrls } from "@plugins/infra/plugins/html-decode/core";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import {
  AssetThumbnail,
  ImageGallery,
} from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { MailProviderConnect } from "@plugins/apps/plugins/mail/plugins/provider/web";
import { MailProviderChoice } from "@plugins/apps/plugins/mail/plugins/cache/web";
import { mailAccountStatus } from "@plugins/apps/plugins/mail/plugins/cache/core";
import {
  Row,
  RowIsland,
} from "@plugins/primitives/plugins/css/plugins/row/web";
import { yieldClass } from "@plugins/primitives/plugins/css/plugins/yield/web";
import {
  FoldMotion,
  FoldSwap,
  useCollapsible,
  PinnedFold,
} from "@plugins/primitives/plugins/collapsible/web";
import {
  hoverRevealGroup,
  hoverRevealTarget,
} from "@plugins/primitives/plugins/hover-reveal/web";
import {
  fullName,
  listTime,
} from "@plugins/apps/plugins/mail/plugins/shell/core";
import {
  avatarColor,
  initials,
} from "@plugins/apps/plugins/mail/plugins/avatars/core";
import {
  isMe,
  repliesGoElsewhere,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  mailAttachment,
  mailThread,
  type MailThreadRefusal,
  type ReaderAttachment,
  type ReaderMessage,
  type ReaderThread,
} from "../../core";
import {
  useInlineImageSrcs,
  withInlineImages,
} from "../internal/inline-images";
import { mailFrameDocument, type MailFramePage } from "../internal/mail-frame";
import {
  attachmentFile,
  attachmentName,
  formatFileSize,
  opensInImageViewer,
} from "../internal/attachment-file";
import { sentVia, toWhom } from "../internal/recipients";
import { mailAttachmentPane } from "../panes";

const checkIcon = symbol("check");
const contentCopyIcon = symbol("content-copy");
const attachIcon = symbol("attach-file");
const downloadIcon = symbol("download");
const expandIcon = symbol("expand-more");
const replyIcon = symbol("reply");
const warningIcon = symbol("warning");

/**
 * One thread, as the prototype's reading pane: a header, then every message
 * oldest first — the last one and the unread ones open, the others folded
 * (a click opens one). An HTML body is framed (`InlineFrame fit`: an opaque
 * origin under the mail policy, as tall as the message); a text body is
 * text. Each message lists its files (open in a tab, or download).
 *
 * The header is the subject itself, no rule under it, so it reads as the top
 * of the thread: the caller's `lead` (the pane's way back), the subject —
 * wrapped over as many lines as it needs, never cut, as Gmail does — with
 * Copy thread ID after its last word, then the caller's `tools` (the
 * thread's triage, then the pane's close) level with its first line.
 */
export function ThreadReader({
  threadId,
  lead,
  tools,
  labels,
  footer,
  hide,
  tail,
}: {
  threadId: string;
  /**
   * Messages the caller draws itself (a draft being sent, drawn by `tail`
   * as the send): left out of the thread, and of what `footer` is given.
   */
  hide?: ReadonlySet<string>;
  /** Drawn after the thread's last message, given the thread (the sends on their way). */
  tail?: (thread: ReaderThread) => ReactNode;
  /** The thread's labels, drawn under its subject (absent: none). */
  labels?: ReactNode;
  /** Drawn under the thread once it is read (the reply box), given the thread. */
  footer?: (thread: ReaderThread) => ReactNode;
  /** Drawn at the bar's start: the pane's way back, when it has one (absent: none). */
  lead?: ReactNode;
  /** The thread's tools (its triage, the pane's close), drawn at the bar's end (absent: none). */
  tools?: ReactNode;
}): ReactNode {
  const live = useLive(mailThread, { id: threadId });
  const read = useMemo(
    () =>
      hide === undefined || hide.size === 0
        ? live
        : mapResource(live, (thread) => ({
            ...thread,
            messages: thread.messages.filter((m) => !hide.has(m.id)),
          })),
    [live, hide],
  );
  return (
    <ThreadReaderFrame
      threadId={threadId}
      read={read}
      lead={lead}
      tools={tools}
      labels={labels}
      footer={footer}
      tail={tail}
    />
  );
}

/**
 * `ThreadReader` given its thread instead of reading it: the header, the
 * messages and the footer, drawn the same way. The reader's live read is
 * the only caller in the app; the Mail thread exhibit hands it a static
 * thread (no account, no mailbox).
 */
export function ThreadReaderFrame({
  threadId,
  read,
  lead,
  tools,
  labels,
  footer,
  tail,
}: {
  threadId: string;
  read: ResourceResult<ReaderThread>;
  lead?: ReactNode;
  tools?: ReactNode;
  labels?: ReactNode;
  footer?: (thread: ReaderThread) => ReactNode;
  tail?: (thread: ReaderThread) => ReactNode;
}): ReactNode {
  let body: ReactNode;
  if (read.status === "loading") {
    body = (
      <Inset x="xl" y="lg">
        <Loading variant="rows" count={6} />
      </Inset>
    );
  } else if (read.status === "error") {
    body = <ReadFailure error={read.error} />;
  } else {
    // Keyed by thread: another thread starts with its own folds.
    body = (
      <ThreadBody
        key={read.data.id}
        thread={read.data}
        labels={labels}
        tail={tail?.(read.data)}
      />
    );
  }
  // The prototype's `.pane`: a card-toned surface ruled off the list, its
  // toolbar row 46px (`.rbar`). It fills the column from the top: the
  // prototype raises it under the list's 48px bar, but here that bar ends at
  // the list's column, so the band above the card was an empty gap.
  return (
    // The card tone is what an open message's pinned header masks with.
    <Stack
      gap="none"
      className="h-full min-h-0 border-l border-border bg-card [--chrome-mask:var(--card)]"
    >
      {/* The pane's own header band: at the surface's top-right corner it
          keeps the floating action bar off the tools' end (the × close). */}
      <PaneHeaderBand>
        <Inset l="xl" r="smd" t="smd">
          <Stack direction="row" align="start" gap="sm">
            {/* The lead and the tools sit level with the subject's first line. */}
            {lead === undefined ? null : (
              // Empty while the pane needs no way back (a wide surface): then
              // it takes no gap, and the subject lines up with the messages.
              <FirstLine variant="title" className="empty:hidden">
                {lead}
              </FirstLine>
            )}
            <Fill>
              <ThreadSubject
                threadId={threadId}
                // Not read yet, or failed (the body says why): no subject.
                subject={foldResource(read, {
                  loading: () => undefined,
                  error: () => undefined,
                  ready: subjectOf,
                })}
              />
            </Fill>
            {tools === undefined ? null : (
              // The line the floating bar centres on, at the surface's corner.
              <PaneHeaderBandLine>
                <FirstLine variant="title" className="gap-2xs">
                  {tools}
                </FirstLine>
              </PaneHeaderBandLine>
            )}
          </Stack>
        </Inset>
      </PaneHeaderBand>
      {body}
      {footer !== undefined && read.status === "ready"
        ? footer(read.data)
        : null}
    </Stack>
  );
}

function subjectOf(thread: ReaderThread): string {
  return thread.subject === "" ? "(no subject)" : thread.subject;
}

/**
 * The thread's subject, wrapping, with Copy thread ID after its last word
 * (nothing until the thread is read: the header then holds only its tools).
 */
function ThreadSubject({
  threadId,
  subject,
}: {
  threadId: string;
  subject: string | undefined;
}): ReactNode {
  if (subject === undefined) return null;
  return (
    <Text
      as="h2"
      variant="title"
      className="tracking-tight [overflow-wrap:anywhere]"
    >
      {subject}{" "}
      {/* One line tall, its button centred in it: the last line keeps its height. */}
      <FirstLine className="align-top">
        <CopyThreadId threadId={threadId} />
      </FirstLine>
    </Text>
  );
}

/**
 * Copies the thread's id (`thread-…`, the one its URL and an agent prompt
 * name it by). The button's own check-mark flash is the feedback; no toast.
 */
function CopyThreadId({ threadId }: { threadId: string }): ReactNode {
  const { copy, copied } = useCopyToClipboard(threadId);
  return (
    <IconButton
      icon={copied ? checkIcon : contentCopyIcon}
      label="Copy thread ID"
      tooltip={copied ? "Copied" : "Copy thread ID"}
      onClick={copy}
    />
  );
}

function ReadFailure({ error }: { error: Error }): ReactNode {
  const code =
    error instanceof ResourceError
      ? (error.code as MailThreadRefusal | null)
      : null;
  if (code === "not-connected") {
    return <MailProviderConnect message={error.message} />;
  }
  if (code === "provider-not-chosen") {
    return <MailProviderChoice message={error.message} />;
  }
  return (
    <Center axis="both" className="h-full p-xl">
      <Placeholder tone={code === null ? "error" : undefined}>
        {code === "gone"
          ? "This conversation is no longer in your mailbox."
          : error.message}
      </Placeholder>
    </Center>
  );
}

function ThreadBody({
  thread,
  labels,
  tail,
}: {
  thread: ReaderThread;
  labels: ReactNode;
  tail: ReactNode;
}): ReactNode {
  const now = useMemo(() => new Date(), []);
  const last = thread.messages.at(-1)?.id;
  // The last and the unread open; one that arrives while open opens too.
  const [folds, setFolds] = useState(() => initialFolds(thread.messages));
  const isOpen = (id: string) => isMessageOpen(folds, id, last);
  const toggle = (id: string) => setFolds((prev) => toggleFold(prev, id, last));
  return (
    // The thread fills the pane, so the reply box sits at its foot.
    // The thread's image files are one gallery: ← / → steps between them.
    <ImageGallery>
      {/* Owned by auto-scroll's scroll owner: what the reader pressed (a
          message's header) does not move while its body unfolds or folds
          away; no fold says what to keep. It keeps nothing across a reload
          until the owner's offset mode (plan task 10,
          task-1797374198-sf7e7t). */}
      <Scroll fill own data-mail-thread={thread.id}>
        <Inset x="xl" t="md" b="xl">
          <Stack gap="lg">
            {labels}
            <Stack gap="none">
              {thread.messages.map((m) => (
                <Message
                  key={m.id}
                  threadId={thread.id}
                  message={m}
                  now={now}
                  folded={!isOpen(m.id)}
                  onToggle={m.id === last ? undefined : () => toggle(m.id)}
                />
              ))}
              {tail}
            </Stack>
          </Stack>
        </Inset>
      </Scroll>
    </ImageGallery>
  );
}

/**
 * A sender's avatar (32px), the same on a folded and an open message: their
 * picture (mail/avatars), else their initials on their colour.
 */
function Avatar({ who }: { who: ReaderMessage["from"] }): ReactNode {
  const key = who === null ? "?" : fullName(who);
  const initialsDisc = (
    <Center
      axis="both"
      aria-hidden
      className={cn("rounded-full text-white", "size-8", rigidClass())}
      style={{ backgroundColor: avatarColor(key) }}
    >
      <Text variant="caption" className="font-semibold">
        {who === null ? "?" : initials(who.name, who.address)}
      </Text>
    </Center>
  );
  return (
    <SenderAvatar
      address={who?.address ?? null}
      className={cn("size-8", rigidClass())}
      fallback={initialsDisc}
    />
  );
}

/**
 * One message: who, to whom, when, its body and its files. The thread draws
 * each of its messages with it, and the attachment pane an attached message
 * (a forwarded mail) — so a message reads the same wherever it is. Wrap it
 * in an `ImageGallery` (its image files step through it).
 *
 * Folded, it is the same header — avatar, name and time — with the message's
 * first line where the addresses go, and its files under it (aligned with the
 * name). Opening and folding swap on one clock each (`FoldSwap`): the body
 * and the files row under a header that does not move, and the header's
 * second line between the first line and the addresses.
 */
export function Message({
  threadId,
  message: m,
  now,
  folded,
  onToggle,
}: {
  threadId: string;
  message: ReaderMessage;
  now: Date;
  /** Drawn as its header and first line; a click on the header opens it. */
  folded: boolean;
  /** Opens or folds it; absent for a message that stays open. */
  onToggle: (() => void) | undefined;
}): ReactNode {
  const fmt = useDateFormatter();
  const me = useAccountAddress();
  // The message's own fold (opened or folded by the thread), and the
  // addresses panel under its header.
  const body = useCollapsible({
    open: !folded,
    onOpenChange: onToggle === undefined ? undefined : () => onToggle(),
    // A folded message's body reads its images, files and frame on mount:
    // a pointer moving down a long thread must not mount every one it rests on.
    warm: false,
  });
  const addresses = useCollapsible();
  const replies = repliesGoElsewhere(m);
  const hasFiles = m.attachments.some((a) => !a.inline);
  // Never on the account's own mail: it says who sent mail FOR someone.
  const via =
    m.from !== null && me.kind === "known" && isMe(m.from, me.address)
      ? null
      : sentVia(m);
  // A sender with no display name: its address is the name, said once.
  const named = m.from !== null && fullName(m.from) !== m.from.address;
  const toWhomButton =
    me.kind === "loading" ? null : (
      <RowIsland className={rigidClass()}>
        <button
          {...addresses.triggerProps}
          title="Show every address"
          className="group/whom rounded-sm hover:bg-hover-fill"
        >
          <Line className="gap-2xs">
            <Text
              variant="caption"
              tone="faint"
              className="group-hover/whom:text-muted-foreground"
            >
              {toWhom(m, me.address)}
            </Text>
            <Icon
              icon={expandIcon}
              className={cn(
                "size-3.5 text-faint-foreground",
                addresses.open && "rotate-180",
              )}
            />
          </Line>
        </button>
      </RowIsland>
    );
  // On the name's line, so it stays top-right when the addresses open.
  const time =
    m.date === null ? null : (
      <Rigid>
        <Text
          variant="caption"
          tone="faint"
          className="tabular-nums"
          title={fmt.numeric(new Date(m.date), { time: true, seconds: true })}
        >
          {listTime(new Date(m.date), now, fmt)}
        </Text>
      </Rigid>
    );
  const header = (
    <Row
      lead={<Avatar who={m.from} />}
      leadAlign="start"
      {...(onToggle === undefined ? {} : body.triggerControlProps)}
      bodyControls
      aria-label={
        onToggle === undefined
          ? undefined
          : folded
            ? "Open this message"
            : "Fold this message"
      }
      // Flush with the message body and the folded lines: no inline inset
      // (a row's own would push the avatar off the body's edge).
      indent={0}
      style={{ paddingInlineEnd: 0 }}
      className="w-full gap-smd"
    >
      <Fill>
        <Stack gap="none">
          <Line className="gap-sm">
            <Fill>
              <Line className="gap-xs">
                {m.from === null ? (
                  <Text variant="label" className="truncate font-semibold">
                    (unknown sender)
                  </Text>
                ) : named ? (
                  <Text variant="label" className="truncate font-semibold">
                    {fullName(m.from)}
                  </Text>
                ) : folded ? (
                  // Folded, the whole header opens the message: the address
                  // is its name here, not a copy button in the way.
                  <Text variant="label" className="truncate font-semibold">
                    {m.from.address}
                  </Text>
                ) : (
                  <CopyAddress address={m.from.address} strong />
                )}
                {via === null ? null : (
                  <Rigid>
                    <Text
                      variant="caption"
                      tone="faint"
                      title={`Sent by ${via.sender?.address ?? via.domain} on behalf of ${via.onBehalfOf}`}
                    >
                      via {via.domain}
                    </Text>
                  </Rigid>
                )}
              </Line>
            </Fill>
            {time}
          </Line>
          {/* Folded, the preview line; open, the addresses: one swap, so the
              header never gets shorter than both on the way. */}
          <FoldSwap
            open={!folded}
            closed={
              <Line>
                <Text variant="caption" tone="faint" className="truncate">
                  {m.preview}
                </Text>
              </Line>
            }
          >
            <Stack gap="none">
              <Line className="gap-xs">
                {m.from !== null && named ? (
                  <>
                    <CopyAddress address={m.from.address} />
                    {toWhomButton === null ? null : (
                      <Rigid>
                        <Text variant="caption" tone="faint">
                          ·
                        </Text>
                      </Rigid>
                    )}
                  </>
                ) : null}
                {toWhomButton}
              </Line>
              {replies === null ? null : (
                <Line className="gap-2xs">
                  <Icon
                    icon={replies.otherOrg ? warningIcon : replyIcon}
                    className={cn(
                      "size-3.5",
                      replies.otherOrg
                        ? "text-warning"
                        : "text-faint-foreground",
                      rigidClass(),
                    )}
                  />
                  <Rigid>
                    <Text variant="caption" tone="faint">
                      Replies go to
                    </Text>
                  </Rigid>
                  <CopyAddress
                    address={replies.to[0]!.address}
                    notable={replies.otherOrg}
                  />
                </Line>
              )}
              <FoldMotion {...addresses.contentProps}>
                <RowIsland className="w-full">
                  <AllAddresses
                    message={m}
                    via={via}
                    me={me.kind === "known" ? me.address : null}
                  />
                </RowIsland>
              </FoldMotion>
            </Stack>
          </FoldSwap>
        </Stack>
      </Fill>
    </Row>
  );
  return (
    <Inset
      b="xs"
      className="border-t border-border first:border-t-0"
      data-mail-message={m.id}
    >
      {/* Open, the header stays pinned at the thread's top while its body
          scrolls under it, until the next message pushes it away — and
          while the body folds away, so a fold from the pinned header keeps
          the header where it was clicked. The body is the head's next
          sibling: the fold hangs from it. */}
      <PinnedFold
        {...body.contentProps}
        pin={{ mask: true }}
        head={<Inset t="md">{header}</Inset>}
        // Folded: its files under the header, aligned with the name — what
        // the body swaps with, on one clock.
        closed={
          <Inset t={hasFiles ? "sm" : undefined} b="sm">
            {hasFiles ? (
              // The avatar's width, so the files line up with the name.
              <Line className="gap-smd">
                <Rigid aria-hidden className="w-8" />
                <Fill>
                  <MessageFiles threadId={threadId} message={m} />
                </Fill>
              </Line>
            ) : null}
          </Inset>
        }
      >
        <Inset t="md">
          <Stack gap="md">
            <MessageBody threadId={threadId} message={m} />
            {m.unknownCharset !== null ? (
              <Text variant="caption" tone="faint">
                This message declares the charset “{m.unknownCharset}”, which
                can’t be decoded here: some characters may show wrong.
              </Text>
            ) : null}
            <MessageFiles threadId={threadId} message={m} />
            <MessageReactions
              message={m}
              me={me.kind === "known" ? me.address : null}
            />
          </Stack>
        </Inset>
      </PinnedFold>
    </Inset>
  );
}

/**
 * A message's files (its non-inline attachments) as chips, or nothing when it
 * has none — drawn under an open message and under a folded one alike, so a
 * file stays one click away without opening the message.
 */
function MessageFiles({
  threadId,
  message: m,
}: {
  threadId: string;
  message: ReaderMessage;
}): ReactNode {
  const files = m.attachments.filter((a) => !a.inline);
  if (files.length === 0) return null;
  return (
    <Cluster gap="xsm">
      {files.map((a) => (
        <AttachmentChip
          key={a.partId}
          threadId={threadId}
          messageId={m.id}
          attachment={a}
        />
      ))}
    </Cluster>
  );
}

/**
 * A message's emoji reactions (reaction messages of the thread, folded onto
 * it by the server) as chips: one per emoji, in the order each was first
 * sent, with how many sent it — who, on hover — and ringed when the account
 * is among them. Nothing when it has none.
 */
function MessageReactions({
  message: m,
  me,
}: {
  message: ReaderMessage;
  me: string | null;
}): ReactNode {
  if (m.reactions.length === 0) return null;
  const byEmoji = new Map<string, ReaderMessage["reactions"]>();
  for (const r of m.reactions) {
    byEmoji.set(r.emoji, [...(byEmoji.get(r.emoji) ?? []), r]);
  }
  return (
    <Cluster gap="xs" role="list" aria-label="Reactions">
      {[...byEmoji].map(([emoji, rs]) => {
        const names = rs.map((r) =>
          r.from === null ? "Someone" : fullName(r.from),
        );
        const mine =
          me !== null && rs.some((r) => r.from !== null && isMe(r.from, me));
        return (
          <Line
            key={emoji}
            role="listitem"
            title={`${names.join(", ")} reacted ${emoji}`}
            className={cn(
              "gap-2xs rounded-full border px-sm py-2xs",
              mine ? "border-ring" : "border-border",
            )}
          >
            <Rigid aria-hidden>{emoji}</Rigid>
            <Text variant="caption" className="tabular-nums">
              {rs.length}
            </Text>
          </Line>
        );
      })}
    </Cluster>
  );
}

/**
 * The account's own address — what "me" is in a recipient list — read from
 * the cache's account status; loading until the status is known, null when
 * no account (or its status could not be read: people are then named).
 */
function useAccountAddress():
  { kind: "loading" } | { kind: "known"; address: string | null } {
  const status = useLive(mailAccountStatus);
  if (status.status === "loading") return { kind: "loading" };
  if (status.status === "error" || status.data.kind === "none") {
    return { kind: "known", address: null };
  }
  return { kind: "known", address: status.data.address };
}

/**
 * An address as a button: a click copies it, its domain a shade stronger
 * than the rest (it is what says who really sent it); a copy glyph shows on
 * hover, a check once copied. An island: in a message header that folds on
 * a click, a click on the address only copies.
 */
function CopyAddress({
  address,
  strong = false,
  notable = false,
}: {
  address: string;
  /** Drawn as the sender's name (a sender with no display name). */
  strong?: boolean;
  /**
   * Drawn in the body tone, so it reads above the faint header around it —
   * a reply-to leaving the sender's organisation: worth noticing, not alarming.
   */
  notable?: boolean;
}): ReactNode {
  const { copy, copied } = useCopyToClipboard(address);
  const at = address.lastIndexOf("@");
  const local = at < 0 ? address : address.slice(0, at);
  const domain = at < 0 ? "" : address.slice(at);
  return (
    <RowIsland className={yieldClass("x")}>
      <button
        type="button"
        onClick={copy}
        title={copied ? "Copied" : `Copy ${address}`}
        aria-label={`Copy ${address}`}
        className={cn(
          hoverRevealGroup,
          "rounded-sm hover:bg-hover-fill",
          yieldClass("x"),
        )}
      >
        <Line className="gap-2xs">
          <Text
            variant={strong ? "label" : "caption"}
            tone={strong || notable ? "default" : "faint"}
            className={cn("truncate", strong && "font-semibold")}
          >
            {local}
            <span
              className={
                strong || notable ? undefined : "text-muted-foreground"
              }
            >
              {domain}
            </span>
          </Text>
          <Icon
            icon={copied ? checkIcon : contentCopyIcon}
            className={cn(
              "size-3",
              rigidClass(),
              copied
                ? "text-success"
                : cn("text-faint-foreground", hoverRevealTarget),
            )}
          />
        </Line>
      </button>
    </RowIsland>
  );
}

/** Every address of a message's header in full, opened from its to-whom phrase. */
function AllAddresses({
  message: m,
  via,
  me,
}: {
  message: ReaderMessage;
  /** Who sent it for the From (`sentVia`): its "Sent by" row. */
  via: ReturnType<typeof sentVia>;
  me: string | null;
}): ReactNode {
  const replies = repliesGoElsewhere(m);
  const people = (
    list: readonly { name: string | null; address: string }[],
    notable = false,
  ): ReactNode => (
    <Stack gap="2xs">
      {list.map((p) => (
        <Line key={p.address} className="gap-xs">
          {p.name === null || p.name.trim() === "" ? null : (
            <Rigid>
              <Text variant="caption" className="font-medium">
                {isMe(p, me) ? "me" : p.name}
              </Text>
            </Rigid>
          )}
          <CopyAddress address={p.address} notable={notable} />
        </Line>
      ))}
    </Stack>
  );
  const rows: [string, ReactNode][] = [];
  if (m.from !== null) rows.push(["From", people([m.from])]);
  if (via !== null) {
    rows.push([
      "Sent by",
      <Line className="gap-xs">
        {via.sender === null ? (
          <Rigid>
            <Text variant="caption">{via.domain}</Text>
          </Rigid>
        ) : (
          <CopyAddress address={via.sender.address} />
        )}
        <Rigid>
          <Text variant="caption" tone="faint" className="whitespace-nowrap">
            on behalf of {via.onBehalfOf}
          </Text>
        </Rigid>
      </Line>,
    ]);
  }
  if (replies !== null) {
    rows.push(["Reply to", people(replies.to, replies.otherOrg)]);
  }
  if (m.to.length > 0) rows.push(["To", people(m.to)]);
  if (m.cc.length > 0) rows.push(["Cc", people(m.cc)]);
  return (
    <Inset x="md" y="smd" className="w-full rounded-md border border-border">
      <Stack gap="xs">
        {rows.map(([label, value]) => (
          <Stack key={label} direction="row" gap="md" align="start">
            <Rigid className="w-14">
              <Text variant="caption" tone="faint">
                {label}
              </Text>
            </Rigid>
            <Fill>{value}</Fill>
          </Stack>
        ))}
      </Stack>
    </Inset>
  );
}

/** The page's origin never changes: nothing to subscribe to. */
const noChange = () => () => {};

const moreIcon = symbol("more-horiz");

/**
 * The app's body text as a frame on a theme page draws it: its colour and
 * font, read off a hidden `body`-variant probe as it mounts. The probe is
 * keyed by the scheme, so a scheme flip mounts it again and reads it again.
 * Null until read.
 */
function useBodyInk(): {
  probe: ReactNode;
  ink: { color: string; font: string } | null;
} {
  const scheme = useColorScheme();
  const [ink, setInk] = useState<{ color: string; font: string } | null>(null);
  const read = useCallback((el: HTMLSpanElement | null) => {
    if (el === null) return;
    const cs = el.ownerDocument.defaultView!.getComputedStyle(el);
    const color = cs.color;
    const font = `${cs.fontSize}/${cs.lineHeight} ${cs.fontFamily}`;
    setInk((prev) =>
      prev !== null && prev.color === color && prev.font === font
        ? prev
        : { color, font },
    );
  }, []);
  return {
    probe: (
      <span
        key={scheme}
        ref={read}
        aria-hidden
        className={cn(textVariantClass("body"), "sr-only")}
      />
    ),
    ink,
  };
}

function MessageBody({
  threadId,
  message: m,
}: {
  threadId: string;
  message: ReaderMessage;
}): ReactNode {
  // The page's own server — the body's rewritten paths resolve against it,
  // and the frame's policy names it — read once mounted (a page has one).
  // Under a transport no URL reaches (an in-browser server) the frame loads
  // nothing by URL: its policy admits `data:` images only.
  const servesUrls = useTransport().servesUrls;
  const origin = useSyncExternalStore(
    noChange,
    () => window.location.origin,
    () => null,
  );
  const scheme = useColorScheme();
  const { probe, ink } = useBodyInk();
  // The quoted history the body ends with, folded behind "…" until asked.
  const history = useCollapsible();
  const historyAt = m.historyAt;
  const images = useInlineImageSrcs(threadId, m.id, m.inlineImages);
  const page = useMemo(
    (): MailFramePage | null =>
      m.paintsOwnColours
        ? { kind: "white" }
        : ink === null
          ? null
          : { kind: "theme", scheme, ink: ink.color, font: ink.font },
    [m.paintsOwnColours, ink, scheme],
  );
  // The whole body's document. Its quoted history (from `historyAt`) folds
  // under ONE frame: a peek clamped at the line the frame reports the
  // history starts at, so "…" only unfolds the frame already laid out. Two
  // frames swapped (the body cut before it folding away as the whole one
  // unfolds) shrank first: the whole one is 0 px until its document
  // reports, ~100 ms after the press, so the "…" under it rose up to 110 px
  // in a thread too short to scroll (report-1797546289-kp5nv1).
  const framed = useMemo(() => {
    if (
      m.html === null ||
      origin === null ||
      page === null ||
      images.kind === "loading"
    )
      return null;
    const resolve = (html: string) =>
      withInlineImages(
        html,
        images.kind === "ready" ? images.srcs : null,
        m.inlineImages.length,
      );
    // Resolved in two halves, so the history's start is found in the framed
    // document: the framing only goes before the body, so the history is its
    // tail. (An image token sits inside a tag; `historyAt` is a tag's start.)
    const at = historyAt ?? m.html.length;
    const history = resolve(m.html.slice(at));
    const doc = mailFrameDocument(
      resolve(m.html.slice(0, at)) + history,
      servesUrls ? origin : null,
      page,
    );
    return {
      doc,
      historyLine: historyAt === null ? null : doc.length - history.length,
    };
  }, [
    m.html,
    historyAt,
    m.inlineImages.length,
    origin,
    images,
    servesUrls,
    page,
  ]);
  // Where the history starts in the framed document, px from its top: not
  // known until the frame reports it (null: the peek shows nothing of a body
  // not laid out yet), `"none"` when the frame lays out nothing after the
  // line — then there is no history to fold and no "…".
  const [historyTop, setHistoryTop] = useState<number | "none" | null>(null);
  // The history is hidden inside the frame (not focusable, found or read)
  // once the fold rests closed at the line: from its first render, and again
  // after each fold-away has run. Shown the moment it opens.
  const [historyRested, setHistoryRested] = useState(true);
  if (history.open && historyRested) setHistoryRested(false);
  const historyFolds = historyAt !== null && historyTop !== "none";
  const historyToggle = !historyFolds ? null : (
    <Cluster>
      <IconButton
        icon={moreIcon}
        label={history.open ? "Hide quoted text" : "Show quoted text"}
        variant="outline"
        {...history.triggerControlProps}
      />
    </Cluster>
  );
  if (m.html !== null && framed === null) {
    return (
      <>
        {probe}
        <Loading label="Loading the message…" />
      </>
    );
  }
  if (framed !== null) {
    const { doc, historyLine } = framed;
    const frame = (
      <InlineFrame
        title={m.subject === "" ? "Message" : m.subject}
        html={doc}
        fit
        line={
          historyLine === null
            ? undefined
            : {
                at: historyLine,
                onTop: setHistoryTop,
                hidden: !history.open && historyRested,
              }
        }
        scheme={page!.kind === "white" ? "light" : scheme}
        allow={["popups", "popups-to-escape-sandbox"]}
        className={cn(
          "block w-full border-0",
          page!.kind === "white" && "rounded-md bg-white",
        )}
      />
    );
    return (
      <Stack gap="xs">
        {probe}
        {historyLine === null || !historyFolds ? (
          frame
        ) : (
          <FoldMotion
            {...history.contentProps}
            peek={`${typeof historyTop === "number" ? historyTop : 0}px`}
            peekEdge="cut"
            onClosed={() => setHistoryRested(true)}
            // A white page clamped mid-way keeps its rounded foot.
            className={page!.kind === "white" ? "rounded-md" : undefined}
          >
            {frame}
          </FoldMotion>
        )}
        {historyToggle}
        {images.kind === "error" ? (
          <Text variant="caption" tone="faint">
            This message’s images couldn’t be loaded: {images.message}
          </Text>
        ) : null}
      </Stack>
    );
  }
  if (m.text === null || m.text.trim() === "") {
    return (
      <Text variant="body" tone="faint">
        (This message has no text.)
      </Text>
    );
  }
  const textClass = "max-w-[66ch] whitespace-pre-wrap [overflow-wrap:anywhere]";
  return (
    <Stack gap="xs">
      <Text variant="body" className={textClass}>
        <LinkedText
          text={
            historyAt === null ? m.text : m.text.slice(0, historyAt).trimEnd()
          }
        />
      </Text>
      {historyAt === null ? null : (
        <FoldMotion {...history.contentProps}>
          <Text variant="body" className={textClass}>
            <LinkedText text={m.text.slice(historyAt).replace(/^\n+/, "")} />
          </Text>
        </FoldMotion>
      )}
      {historyToggle}
    </Stack>
  );
}

/**
 * A plain-text body with every bare URL in it a link opening a new tab, as
 * Gmail shows one — found by `html-decode`'s `findBareUrls`, which reads a
 * URL the same way the HTML path's `linkifyBareUrls` does.
 */
function LinkedText({ text }: { text: string }): ReactNode {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const u of findBareUrls(text)) {
    if (u.start > at) parts.push(text.slice(at, u.start));
    parts.push(
      <a
        key={u.start}
        {...newTabAnchorProps(u.href)}
        className="text-primary-text underline underline-offset-2"
      >
        {u.text}
      </a>,
    );
    at = u.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/**
 * A file of a message, opened in the app: an image as a thumbnail chip (the
 * image viewer, the thread's images one gallery), an attached message (a
 * forwarded mail) or a file the file viewer previews (PDF, media, text,
 * markdown, HTML…) as a chip opening it in the attachment pane beside the
 * thread, anything else as a download — each with a Download beside it.
 */
function AttachmentChip({
  threadId,
  messageId,
  attachment: a,
}: {
  threadId: string;
  messageId: string;
  attachment: ReaderAttachment;
}): ReactNode {
  const name = attachmentName(a);
  const file = attachmentFile(threadId, messageId, a);
  // An element's own load: the path on the page's server, a blob URL of the
  // bytes on an in-browser one (which no URL reaches).
  const save = useAssetSrc(
    assetPath(
      mailAttachment,
      { threadId, messageId, partId: a.partId },
      { download: "1" },
    ),
  );
  const openPane = useOpenPane();
  if (save.kind === "loading") {
    return (
      <Text variant="caption" tone="faint">
        {name}…
      </Text>
    );
  }
  if (save.kind !== "ready") {
    return (
      <Text variant="caption" tone="faint">
        {name} ({save.message})
      </Text>
    );
  }
  const title = `${name} · ${formatFileSize(a.size)}`;
  const download = (
    <IconButton
      icon={downloadIcon}
      label={`Download ${name}`}
      variant="outline"
      nativeButton={false}
      render={<a href={save.src} download={name} />}
    />
  );
  // An image is its thumbnail with the Download beside it; any other file is
  // one compact split chip — the file (opened in the pane, which says so when
  // it has no preview of it) · its Download — at the xs density, so its label
  // is the caption rung the message's own header text is, not body text.
  if (opensInImageViewer(a)) {
    return (
      <ControlSizeProvider size="xs">
        <Line className="gap-2xs">
          <AssetThumbnail
            asset={file.asset}
            size="chip"
            image={{ name, sourceLabel: "Attached" }}
          />
          {download}
        </Line>
      </ControlSizeProvider>
    );
  }
  const label = (
    <>
      <Icon icon={attachIcon} className="text-faint-foreground" />
      <span className="max-w-48 truncate">{name}</span>
      <span className="text-faint-foreground tabular-nums">
        {formatFileSize(a.size)}
      </span>
    </>
  );
  return (
    <ControlSizeProvider size="xs">
      <ButtonGroup>
        <Button
          variant="outline"
          tooltip={title}
          {...openPane.link(
            mailAttachmentPane,
            { threadId, messageId, partId: a.partId },
            { mode: "push" },
          )}
        >
          {label}
        </Button>
        {download}
      </ButtonGroup>
    </ControlSizeProvider>
  );
}
