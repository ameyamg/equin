import {
  Pane,
  PaneChrome,
  defineRoute,
  resolveRow,
} from "@plugins/primitives/plugins/pane/web";
import { rowOrStale, useLive } from "@plugins/network/plugins/live/web";
import { imageRequests } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { synthesiseTitleFallback } from "@plugins/tasks/plugins/task-title/core";
import { imageStudioApp } from "@plugins/apps/plugins/image-studio/plugins/shell/core";
import { CanvasScreen } from "./components/canvas-screen";
import { viewerParam } from "./internal/viewer-param";

/**
 * The canvas: one request's images on stage (`;image` the focused one,
 * `;open` the one open in the viewer), its thread's history under them and
 * the thread beside them. A route of its own (`/images/canvas/<request>`), so
 * Esc and ← Gallery are pane navigation and a canvas is a link.
 */
const canvasRoute = defineRoute({
  id: "image-studio-canvas",
  segment: "canvas/:requestId;image;open",
});

/** The request's prompt, short, as the tab's title. */
function useCanvasTitle(params: { requestId: string }): string | undefined {
  const request = rowOrStale(useLive(imageRequests, { id: params.requestId }));
  return request === undefined
    ? undefined
    : synthesiseTitleFallback(request.prompt);
}

function useResolveRequest(params: { requestId: string }) {
  return resolveRow(useLive(imageRequests, { id: params.requestId }));
}

export const canvasPane = Pane.define({
  route: canvasRoute,
  app: imageStudioApp,
  titleOwner: true,
  title: { useText: useCanvasTitle, fallback: "Canvas" },
  useResolve: useResolveRequest,
  component: CanvasPaneBody,
});

function CanvasPaneBody() {
  const { requestId, image, open } = canvasPane.useParams();
  const setParams = canvasPane.useSetParams();
  const viewer = viewerParam(open, (next, opts) =>
    setParams({ requestId, image, open: next }, opts),
  );
  return (
    <PaneChrome pane={canvasPane} layout="fill">
      <CanvasScreen
        requestId={requestId}
        focusedId={image ?? null}
        viewer={viewer}
      />
    </PaneChrome>
  );
}
