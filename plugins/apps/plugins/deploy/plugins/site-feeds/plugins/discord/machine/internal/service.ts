import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** Discord's API, reached through a channel's webhook: site feed items posted, edited and deleted. */
export const discordService = defineExternalService({
  id: "discord",
  provider: "discord",
  account: "webhook",
  // Every spelling parseDiscordWebhookUrl accepts: discord.com or the legacy
  // discordapp.com, and their ptb. / canary. clients.
  hosts: ["discord.com", "*.discord.com", "discordapp.com", "*.discordapp.com"],
  consoleUrl: "https://discord.com/developers/docs/resources/webhook",
  billing: {
    free: "Webhooks are free: Discord bills no API call, it only rate-limits them.",
  },
});
