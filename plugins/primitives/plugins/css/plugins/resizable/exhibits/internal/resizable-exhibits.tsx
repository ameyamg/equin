import type { ReactElement } from "react";
import {
  isolatedExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@plugins/primitives/plugins/css/plugins/resizable/web";

/** One panel: its name, centred on the page ground. */
function Side({ children }: { children: string }): ReactElement {
  return (
    <Center className="size-full text-muted-foreground">
      <Text variant="caption">{children}</Text>
    </Center>
  );
}

/** Two panels split `orientation`-wise by a separator (Tab to it to see its
 *  focus ring; arrows resize), in a 240px-tall bordered stage. */
function Split({
  orientation,
}: {
  orientation: "horizontal" | "vertical";
}): ReactElement {
  return (
    <div className="h-60 rounded-md border">
      <ResizablePanelGroup orientation={orientation}>
        <ResizablePanel id="first" minSize="20%">
          <Side>First</Side>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="second" minSize="20%">
          <Side>Second</Side>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

export const resizableExhibits: Exhibit[] = [
  isolatedExhibit({
    id: "resizable/side-by-side",
    label: "Resizable — panels side by side",
    widths: [480],
    render: () => <Split orientation="horizontal" />,
  }),
  isolatedExhibit({
    id: "resizable/stacked",
    label: "Resizable — panels stacked",
    widths: [480],
    render: () => <Split orientation="vertical" />,
  }),
];
