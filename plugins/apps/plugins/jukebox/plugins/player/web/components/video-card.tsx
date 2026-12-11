import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Clip } from "@plugins/primitives/plugins/css/plugins/clip/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { canMoveStage, parkingElement, placeStage } from "../internal/store";

/**
 * The video, 16:9: a viewport the player's stage is moved into on mount and
 * back to its parking spot on unmount (before React detaches this element,
 * so the iframe is never out of the document) — never reloaded.
 */
export function VideoCard(): ReactNode {
  return (
    <Clip className="relative aspect-video w-96 rounded-md bg-black">
      {canMoveStage ? (
        <StageViewport />
      ) : (
        <Center className="size-full">
          <Text variant="caption" tone="muted">
            This browser cannot show the playing video here (no
            Element.moveBefore); it plays on, unseen.
          </Text>
        </Center>
      )}
    </Clip>
  );
}

function StageViewport(): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) throw new Error("VideoCard: element missing");
    placeStage(el);
    return () => placeStage(parkingElement());
  }, []);
  return <div ref={ref} className="size-full" />;
}
