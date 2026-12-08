import { useState } from "react";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  ImageGallery,
  ViewerDetailsRow,
  ViewerDetailsSection,
  ViewerThumbnail,
  type ViewerExtensions,
  type ViewerImage,
} from "../../web";

const iterateIcon = symbol("forum");
const remixIcon = symbol("shuffle");

/** A generated picture, as a data: URI (so copy and download work too). */
function art(
  width: number,
  height: number,
  from: string,
  to: string,
  sun: string,
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${width * 0.68}" cy="${height * 0.42}" r="${Math.min(width, height) * 0.16}" fill="${sun}"/><path d="M0 ${height * 0.78} L${width * 0.3} ${height * 0.55} L${width * 0.55} ${height * 0.72} L${width * 0.8} ${height * 0.5} L${width} ${height * 0.68} L${width} ${height} L0 ${height} Z" fill="#14121f" opacity="0.85"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

interface Generated {
  readonly image: ViewerImage;
  readonly prompt: string;
  readonly model: string;
  readonly quality: string;
  readonly seconds: number;
  readonly cost: string;
}

const GENERATED: readonly Generated[] = [
  {
    image: {
      src: art(1600, 900, "#ff9a62", "#5b3a8c", "#ffe4a8"),
      name: "lighthouse-dusk.svg",
      sourceLabel: "Image Studio",
      width: 1600,
      height: 900,
    },
    prompt: "isometric lighthouse on a cliff at dusk, flat vector",
    model: "Nano Banana 3",
    quality: "High",
    seconds: 6.2,
    cost: "$0.039",
  },
  {
    image: {
      src: art(900, 1200, "#7fd3ff", "#1d3f72", "#fff6d6"),
      name: "harbour-morning.svg",
      sourceLabel: "Image Studio",
      width: 900,
      height: 1200,
    },
    prompt: "a quiet harbour in the morning, flat vector, portrait",
    model: "GPT Image 2.6",
    quality: "Medium",
    seconds: 11.4,
    cost: "$0.042",
  },
  {
    image: {
      src: art(1024, 1024, "#b8f2c8", "#2a6b5a", "#fffbe0"),
      name: "valley-noon.svg",
      sourceLabel: "Image Studio",
      width: 1024,
      height: 1024,
    },
    prompt: "green valley at noon under a pale sun, flat vector",
    model: "FLUX 3",
    quality: "Low",
    seconds: 3.1,
    cost: "$0.012",
  },
];

/** Which generated image a viewer image is: the exhibit's own records. */
function recordOf(image: ViewerImage): Generated {
  const found = GENERATED.find((g) => g.image.src === image.src);
  if (!found) throw new Error(`No record for ${image.name}`);
  return found;
}

/** Stands in for a real action's server call: the button pends meanwhile. */
const pretendWork = () =>
  new Promise<void>((resolve) => window.setTimeout(resolve, 700));

/**
 * The viewer as the Image Studio extends it: Iterate (primary) and Remix in
 * the top bar, and an Info panel with the image's prompt and settings. Click
 * a thumbnail to open it. Nothing is written: an action only says what it
 * would have done, under the thumbnails.
 */
export default function WithExtensionsExhibit() {
  const [last, setLast] = useState<string | null>(null);
  const extensions: ViewerExtensions = {
    actions: ({ image }) => [
      {
        id: "iterate",
        label: "Iterate",
        icon: iterateIcon,
        emphasis: "primary",
        shortcut: "e",
        run: async ({ close }) => {
          await pretendWork();
          setLast(`Iterate on ${image.name}`);
          close();
        },
      },
      {
        id: "remix",
        label: "Remix",
        icon: remixIcon,
        shortcut: "r",
        run: async () => {
          await pretendWork();
          setLast(`Remix of ${image.name}`);
        },
      },
    ],
    details: {
      label: "Info",
      render: ({ image }) => {
        const g = recordOf(image);
        return (
          <>
            <ViewerDetailsSection title="Prompt">
              <Text variant="body">{g.prompt}</Text>
            </ViewerDetailsSection>
            <ViewerDetailsSection title="Settings">
              <ViewerDetailsRow label="Size">
                {image.width} × {image.height}
              </ViewerDetailsRow>
              <ViewerDetailsRow label="Model">{g.model}</ViewerDetailsRow>
              <ViewerDetailsRow label="Quality">{g.quality}</ViewerDetailsRow>
              <ViewerDetailsRow label="Took">{g.seconds}s</ViewerDetailsRow>
              <ViewerDetailsRow label="Cost">{g.cost}</ViewerDetailsRow>
            </ViewerDetailsSection>
          </>
        );
      },
    },
  };
  return (
    <Stack gap="md">
      <ImageGallery extensions={extensions}>
        <Cluster>
          {GENERATED.map((g) => (
            <ViewerThumbnail key={g.image.src} image={g.image} />
          ))}
        </Cluster>
      </ImageGallery>
      <Text variant="caption" tone="muted">
        {last ??
          "Open an image: Iterate and Remix are in its top bar, Info beside it."}
      </Text>
    </Stack>
  );
}
