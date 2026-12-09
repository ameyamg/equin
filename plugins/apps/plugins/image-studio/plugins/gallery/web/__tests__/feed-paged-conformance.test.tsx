/**
 * The Feed drawing a paged read: unconfigured (as the shared suite mounts
 * it), each row is its own batch stacked in document order — a released page
 * is one placeholder exactly as tall as its rows, nothing after it moves, no
 * scroll is written, the reader is kept on a landing (data-view's
 * `describePagedConformance`).
 */

import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { describePagedConformance } from "@plugins/primitives/plugins/data-view/web/testing";
import { IMAGE_FEED_TYPE, ImageFeedView } from "../components/feed-view";

afterEach(cleanup);

describePagedConformance({
  view: { type: IMAGE_FEED_TYPE, component: ImageFeedView },
  layout: "stack",
});
