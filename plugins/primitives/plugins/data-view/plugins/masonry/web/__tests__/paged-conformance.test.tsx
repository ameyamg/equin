/**
 * The masonry drawing a paged read: one placeholder exactly as tall as the
 * released tiles' room, nothing after it moving (the band continues its
 * layout from the released tiles' column bottoms), no scroll written, the
 * reader kept on a landing. Run against the real body on a laid-out page by
 * data-view's shared suite (`describePagedConformance`, `data-view/web/testing`).
 *
 * Run: `./equin test plugins/primitives/plugins/data-view/plugins/masonry`.
 */

import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { describePagedConformance } from "@plugins/primitives/plugins/data-view/web/testing";
import { MasonryView } from "../components/masonry-view";

afterEach(cleanup);

describePagedConformance({
  view: { type: "masonry", component: MasonryView },
  layout: { placed: { width: 800 } },
});
