# Image generation — vision

Status: vision (no code yet). The UI is prototyped in
`proto-1794402256-h6epb3` ("Image Studio"). A follow-up task plans and builds it.

## Why

Agents need to make images: hero illustrations for the website, album art for
Sonata, empty-state art for Places, app icons, placeholders. Today they can't, so
the images are missing or stock photos. People want the same for themselves, in
one place.

So image generation is first a **capability** agents call, and second an **app**
where a person browses every image made (by them or by any agent) and iterates on
one in natural language.

## What the user gets

1. **An agent tool.** Any agent conversation can call `generate_image` (prompt,
   optional reference images, size, count, model). The images land as conversation
   attachments and in the shared gallery, linked to the conversation that made them.
2. **Image Studio**, a gallery-first app (the prototype is the reference for look
   and flows):
   - The collection is a **DataView** of images. Its views are the sources (All /
     Mine / From agents / saved views), and each view keeps its own **mode**
     (Grid / Feed), exactly as in Places.
   - **Grid** is masonry with continuous zoom (slider, ⌘-scroll, pinch). Zoomed
     out it becomes a contact sheet: square crops, hairline gaps, no chrome.
   - A floating **prompt bar** at the bottom: size, quality, count, model, estimated
     cost.
   - Opening an image uses **the standard equin image viewer**
     (`primitives/overlay/image-viewer`), extended — see below.
   - **Canvas mode.** Submitting a prompt, or pressing *Iterate* on any image,
     turns the main area into that image's conversation: the current request's
     images large on a stage, the request history as a strip, the conversation
     pane on the right. Esc / "← Gallery" returns.

## Key decisions

### Every image belongs to a conversation, and iterating is talking to an agent

Current image models are multimodal LLMs: "same thing, at night, keep the
framing" works. The most flexible way to expose that is **an equin agent
conversation driving the image tool**, not a bespoke chat with the image model:

- The agent turns vague asks into good prompts, picks the reference image,
  chooses the model, and can chain other work (put the image in a page, file a
  task, crop).
- One iteration path for both the user's images and agents' images: *Iterate* on
  any image opens its conversation.
- Images made from the Studio's prompt bar start a new conversation too, so they
  are iterable the same way.

Provider-side multi-turn state (where a provider has one) is an internal detail
of the tool: the tool keeps whatever it needs per image so a follow-up continues
the provider's chain; when a provider has none, the reference image carries the
continuity.

### Providers are pluggable; Runware first

The model must be switchable, and the set of providers is open. Design it as a
**collection**: an image-provider contract (generate / edit with references,
the models it offers with their capabilities — sizes, max count, transparency,
edit support, cost estimate) that provider plugins contribute to. The tool, the
Studio and the model picker only use the generic contract and never name a
provider (collection–consumer separation).

**Runware is the first and only provider at launch.** It is one API in front of
many models (OpenAI's GPT Image, Google's Nano Banana, FLUX, Seedream, …), each
named by an AIR id (e.g. `openai:1@1`, `google:nano-banana@2.1`), all through one
`imageInference` task. So one integration already gives the user the model
choice, and the model picker lists the models the provider exposes. Direct
OpenAI / Google providers can be added later as further contributions, with
nothing else changing.

Model quality as of late 2026 (third-party rankings, provisional): GPT Image is
usually first on raw quality; Nano Banana is usually preferred for multi-turn
editing and consistency, and is much faster and cheaper. Being able to switch is
the point; the default is a setting.

### Images are records, not files in a conversation

An image record holds: the stored bytes (via the existing attachments/asset
infrastructure), prompt, the model's revised prompt if any, provider + model,
settings, cost, duration, the request (batch) it came from, its reference
image(s), and the conversation that made it. The gallery is a live collection
over those records (bounded, `network/live`), so it updates as an agent
generates.

### Extend the shared image viewer, don't fork it

Image Studio opens images in the one viewer every surface uses. The viewer gains
extension points: extra top-bar actions (*Iterate*, *Remix*) and a details side
region (prompt, conversation, settings, siblings, edit lineage). Other apps can
use them later (e.g. details for a mail attachment).

### Credentials and cost

The provider key lives in equin's secrets / Accounts (one key shared by the Studio
and the agents' tool). The no-key state is a "connect" screen. Each generation
records its cost; spending is visible (the Studio, and later a budget like the
Google Maps usage budgets).

## Out of scope for the first version

- Masks / inpainting UI (the brush is in the prototype as a placeholder).
- Video, upscaling, background removal as separate tools (Runware has them, so
  they can be added as more tools later).
- Direct OpenAI / Google providers.
- Sharing / publishing images outside equin.

## Open questions for the planning task

- Where the umbrella lives (e.g. `plugins/media/plugins/image-gen/` with
  `providers/runware`, `tool`, `studio` children) — check `media/` and the
  `apps/` conventions.
- Which conversation the Studio's prompt bar creates (a normal task + attempt, or
  a lighter conversation kind) and which agent/mandate it runs under.
- How the tool delivers images to the calling agent (attachment the agent can
  see, so it can judge and iterate on its own output).
- Exact viewer extension-point shapes (render slots on the viewer).

## References

- Prototype: `proto-1794402256-h6epb3`.
- Runware model catalog and AIR ids: https://runware.ai/docs/image-inference/models ,
  model search: https://runware.ai/docs/models-api/model-search
- OpenAI multi-turn image editing (Responses API, `previous_response_id`):
  https://developers.openai.com/api/docs/guides/tools-image-generation
