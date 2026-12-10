export {
  isOneClickPost,
  listUnsubscribeUris,
  MAIL_UNSUBSCRIBE_VIAS,
  parseMailto,
  unsubscribeMethods,
  type MailUnsubscribeMethod,
  type MailUnsubscribeVia,
} from "./internal/method";
export {
  MAIL_UNSUBSCRIBE_STATES,
  MailUnsubscribeOfferSchema,
  offerOf,
  RARELY_OPENED_MIN_SEEN,
  RARELY_OPENED_UNREAD_SHARE,
  rarelyOpened,
  type MailUnsubscribeOffer,
  type MailUnsubscribeState,
} from "./internal/offer";
export {
  mailUnsubscribeIdKind,
  type MailUnsubscribeId,
} from "./internal/id-kind";
export {
  requestMailUnsubscribe,
  undoMailUnsubscribe,
} from "./internal/endpoints";
