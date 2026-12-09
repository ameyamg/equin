import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { mailAvatarsContributions } from "./internal/served";

export {
  _mailAvatarContacts,
  _mailAvatarDomains,
  _mailAvatars,
  _mailAvatarSync,
  _mailContacts,
} from "./internal/tables";
export type { MailAvatarSyncOutcome } from "./internal/tables";
export { mailAvatarAttachments } from "./internal/schema-attachments";

export default {
  description:
    "Mail's sender pictures, server half: the mail_avatars table (one row per sender address Mail has drawn: its picture's attachment and source — people or bimi — and when it was resolved, null while wanted), mail_avatar_domains (each sender domain's BIMI logo, resolved once), mail_avatar_contacts (the People index: every contact address with a photo of its own) and mail_contacts (the People directory: every contact address with its name, served as mail.contacts — the ones matching a typed prefix, compose's recipient suggestions), mail_avatar_sync (the contacts sync's last outcome), the mail_avatars_attachments link (each address to its picture, so the attachments' orphan sweep keeps it), and mail.avatars served lookup-only by address.",
  contributions: mailAvatarsContributions,
} satisfies ServerPluginDefinition;
