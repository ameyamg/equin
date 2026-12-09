import type { CameraView } from "@plugins/map/core";
import { onOneFingerZoom } from "@plugins/primitives/plugins/dom/plugins/gestures/web";
import { flyCamera } from "./fly-camera";

/**
 * One-finger zoom over `map` (gestures' `onOneFingerZoom`: tap, then press
 * again and drag), which Google's JS map lacks — a finger only pans it. Here
 * only the camera: the zoom keeps the first tap's world point still, fractional
 * zoom is on while it moves, and a raster map is brought back to a whole level
 * once it rests. A double tap zooms in one level there. Returns the detach.
 */
export function attachDoubleTapZoom(map: google.maps.Map): () => void {
  const div = map.getDiv();
  /**
   * What the zoom keeps still: the world point under the first tap, its
   * offset from centre, and the map's fractional setting to put back.
   */
  let anchor: {
    world: google.maps.Point;
    dx: number;
    dy: number;
    wasFractional: boolean;
  } | null = null;
  let stopFlight: (() => void) | null = null;

  const viewAt = (zoom: number): CameraView | null => {
    const projection = map.getProjection();
    if (anchor === null || projection == null) return null;
    const scale = 2 ** zoom;
    const center = projection.fromPointToLatLng(
      new google.maps.Point(
        anchor.world.x - anchor.dx / scale,
        anchor.world.y - anchor.dy / scale,
      ),
    );
    return center === null ? null : { center: center.toJSON(), zoom };
  };

  const fly = (zoom: number) => {
    const view = viewAt(zoom);
    if (view !== null) stopFlight = flyCamera(map, view);
    else map.setZoom(zoom);
  };

  const detach = onOneFingerZoom(div, {
    begin: ({ clientX, clientY }) => {
      const zoom = map.getZoom();
      const center = map.getCenter();
      const projection = map.getProjection();
      const c =
        center === undefined ? null : projection?.fromLatLngToPoint(center);
      if (zoom === undefined || c == null) return null;
      stopFlight?.();
      stopFlight = null;
      const rect = div.getBoundingClientRect();
      const dx = clientX - rect.left - rect.width / 2;
      const dy = clientY - rect.top - rect.height / 2;
      const scale = 2 ** zoom;
      const wasFractional =
        (map.get("isFractionalZoomEnabled") as boolean | null | undefined) ??
        map.getRenderingType() === "VECTOR";
      map.setOptions({ isFractionalZoomEnabled: true });
      anchor = {
        world: new google.maps.Point(c.x + dx / scale, c.y + dy / scale),
        dx,
        dy,
        wasFractional,
      };
      return {
        zoom,
        min: (map.get("minZoom") as number | null | undefined) ?? 0,
        max: (map.get("maxZoom") as number | null | undefined) ?? 22,
      };
    },
    zoomTo: (zoom) => {
      const view = viewAt(zoom);
      if (view !== null) map.moveCamera(view);
    },
    // At rest: the fractional setting put back, and a raster map brought to
    // a whole level — gliding there, or at once.
    settle: (zoom, glide) => {
      const wasFractional = anchor?.wasFractional ?? true;
      map.setOptions({ isFractionalZoomEnabled: wasFractional });
      const whole = Math.round(zoom);
      if (wasFractional || whole === zoom) return;
      if (glide) fly(whole);
      else map.setZoom(whole);
    },
    // A double tap: one level in, gliding there.
    doubleTap: () => {
      const zoom = map.getZoom();
      if (zoom === undefined || anchor === null) return;
      const { wasFractional } = anchor;
      map.setOptions({ isFractionalZoomEnabled: wasFractional });
      const max = (map.get("maxZoom") as number | null | undefined) ?? 22;
      fly(Math.min(max, (wasFractional ? zoom : Math.round(zoom)) + 1));
    },
  });
  return () => {
    detach();
    stopFlight?.();
  };
}
