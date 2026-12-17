import type { ThreadId } from "../../core";
import { MailProviderUi } from "../slots";

/**
 * Where `thread` opens in its provider's own web app, and that app's name:
 * the registered provider `providerId` names (the account's,
 * `mail.account-status`), its `threadUrl` for `address`. Null: the provider
 * has no web app.
 */
export function useThreadWebUrl(
  providerId: string,
  thread: ThreadId,
  address: string,
): { label: string; url: string } | null {
  const providers = MailProviderUi.Connect.useContributions();
  const provider = providers.find((p) => p.id === providerId);
  if (provider === undefined) {
    throw new Error(
      `Mail: the account's provider "${providerId}" is not registered in this page`,
    );
  }
  if (provider.threadUrl === undefined) return null;
  return { label: provider.label, url: provider.threadUrl(thread, address) };
}
