import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { GenerateMore } from "./components/generate-more";
export { useGenerations, type GenerationRow } from "./internal/reads";

export default {
  description:
    'More cards for a lesson, web half: GenerateMore — the "10 more" chip on a lesson row (shown on hover; "writing…" while the cards are written, "Retry" with its reason after a failure, which is also toasted; disabled with the reason where writing is unavailable — a host without the computer, the website\'s demo) — and useGenerations, a deck\'s lessons\' last generations read live.',
} satisfies PluginDefinition;
