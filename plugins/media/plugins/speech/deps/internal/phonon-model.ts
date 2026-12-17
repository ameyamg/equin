import { defineDep } from "@plugins/infra/plugins/deps/deps";
import { download } from "@plugins/infra/plugins/deps/plugins/download/deps";
import { PHONON_EN_MODEL_DEP_ID } from "../../core";

/** Gradium's Phonon 31M English (Apache 2.0), at one commit. */
const REPO =
  "https://huggingface.co/gradium/phonon-31m-en/resolve/0a1604157a6c659480e779361a61f809451d0d49";

/**
 * Phonon 31M English, sha256-pinned: the four files mlx-audio loads it from
 * (measured in the voice mode's stage 0: a folder with only these loads and
 * speaks, offline). Each voice of the catalogue (`core/voices.ts`) is a file
 * here; more voices are 256 KB embeddings from `gradium/phonon-voices`.
 */
export const phononModelDep = defineDep({
  id: PHONON_EN_MODEL_DEP_ID,
  owner: "media/speech",
  description:
    "Phonon 31M English (Gradium, Apache 2.0): on-device text-to-speech for spoken replies",
  sizeHint: "≈105 MB",
  source: download({
    files: [
      {
        name: "config.json",
        url: `${REPO}/config.json`,
        sha256:
          "b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85",
      },
      {
        name: "model.safetensors",
        url: `${REPO}/model.safetensors`,
        sha256:
          "8a04cf833cfe69b67c2ec968b2d31244655b9accc84ade9c0ebcc176f2074607",
      },
      {
        name: "tokenizer.model",
        url: `${REPO}/tokenizer.model`,
        sha256:
          "82e4572006d64d483317074c22c368e87779640b6f3a9dcd07b7caae32b030ce",
      },
      {
        name: "default-voice.safetensors",
        url: `${REPO}/default-voice.safetensors`,
        sha256:
          "dc537478eaadc1a5257fcda2e3501ab81e14c111a5d95a5838f350db2afd0f1a",
      },
    ],
  }),
  updates: {
    none: "a pinned model: moved by hand when a better one is chosen",
  },
});
