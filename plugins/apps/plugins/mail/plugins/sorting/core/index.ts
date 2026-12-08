export {
  labelBundle,
  labelOfBundle,
  MAIL_BUNDLE_IDS,
  MAIL_BUNDLES,
  bundleFolds,
  type MailBundle,
  type MailBundleId,
} from "./internal/bundles";
export { mailInboxFoldOf } from "./internal/fold";
export {
  listIdOf,
  MAIL_FACT_KINDS,
  matchRule,
  ruleMatches,
  senderKeyOf,
  type MailFactKind,
  type MailSortRule,
  type MailSortRuleMatch,
} from "./internal/rules";
export {
  factNeedsUntil,
  factOfGiven,
  factWhen,
  GivenWhenSchema,
  MailGivenFactSchema,
  inPersonPlace,
  instantOfWhen,
  MAIL_FACT_LINKS_MAX,
  MAIL_LINK_ACTIONS,
  MailFactLinkSchema,
  MailFactSchema,
  MailFactTimeError,
  ModelFactSchema,
  ModelWhenSchema,
  storedFactOf,
  type MailFact,
  type GivenWhen,
  type MailFactLink,
  type MailGivenFact,
  type MailLinkAction,
  type MailMoney,
  type ModelFact,
  type ModelWhen,
} from "./internal/fact";
export {
  heldOnArrival,
  isSortable,
  MAIL_HOLD_MS,
  MAIL_NEW_WITHIN_MS,
  MAIL_SORT_BY,
  MAIL_SORT_STATES,
  labelIsBundled,
  MEMO_AGREE_MIN,
  stage1,
  threadDerived,
  threadLabelBundle,
  type MailBundleSettings,
  type MailMessageSort,
  type MailSenderMemo,
  type MailSenderRule,
  type MailSortBy,
  type MailSortState,
} from "./internal/sort";
export { mailBundlesConfig, mailSortingConfig } from "./internal/config";
export {
  mailSortingStatus,
  MailSortingStatusSchema,
  SORT_WAIT_ATTENTION_MS,
  type MailSortingStatus,
} from "./internal/status";
export {
  MAIL_PENDING_WHERE,
  mailPendingCount,
  MailPendingCountSchema,
  type MailPendingCount,
} from "./internal/pending";
export {
  isUpcomingFact,
  mailUpcoming,
  UPCOMING_KINDS,
  UPCOMING_PAST_MS,
  upcomingTitle,
  type MailUpcomingRow,
  type UpcomingKind,
} from "./internal/upcoming";
export {
  MAIL_THREAD_SORT_REFUSALS,
  mailThreadSort,
  MailThreadSortSchema,
  MailSortUndoSchema,
  moveMailSort,
  senderOfKey,
  undoMailSortMove,
  type MailSortUndo,
  type MailThreadSort,
} from "./internal/move";
export {
  mailSortCorrectionIdKind,
  type MailSortCorrectionId,
} from "./internal/correction-id";
export {
  addressDomain,
  dkimAligned,
  inviteFacts,
  inviteOfIcs,
  isCalendarAttachment,
  MAIL_INVITE_BYTES_MAX,
  mergeInviteFact,
  type MailInvite,
  type MailInviteFact,
  type MailInviteReading,
  type MailInviteRow,
} from "./internal/invite";
