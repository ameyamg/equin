import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ImageGen } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { fakeImageProvider } from "./internal/fake";

export {
  FAKE_MODEL,
  FAKE_PROVIDER_ID,
  fakeImageProvider,
} from "./internal/fake";
export { encodePng } from "./internal/png";

export default {
  description:
    "The fake image provider (id fake, model fake/test-pattern): free, deterministic test patterns made on this host — diagonal bands seeded by the prompt, sized as the preset asks, transparent when asked — so the generate_image tool and Image Studio run end to end without a provider account. A prompt holding [fail:<kind>] fails the whole request with that provider error; [fail-last:<kind>] fails only the batch's last image (a partial batch); [handoff:<n>] hands the request off and answers on its n-th collect, a second apart (the handoff path, as Runware's past its 120 s window).",
  contributions: [ImageGen.Provider(fakeImageProvider)],
} satisfies ServerPluginDefinition;
