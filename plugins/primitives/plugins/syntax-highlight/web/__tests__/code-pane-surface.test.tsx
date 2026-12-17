import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { CodePaneSurface } from "../index";

// A CODE PANE SWITCHES FROM ITS PLAIN TEXT TO THE HIGHLIGHTED HTML IN PLACE.
//
// report-1797532370-ucxpc2: the pane drew the plain code as children of its
// scroller, then the highlighter's HTML as that scroller's innerHTML; the
// scroller draws children of its own, so the update gave one element both and
// React threw #60. The HTML now sits on an element inside the scroller.

afterEach(() => cleanup());

describe("CodePaneSurface", () => {
  it("goes from children to highlighted HTML and back without React #60", () => {
    const view = render(
      <CodePaneSurface>
        <pre>plain</pre>
      </CodePaneSurface>,
    );
    expect(view.container.textContent).toBe("plain");
    view.rerender(<CodePaneSurface html="<pre>highlighted</pre>" />);
    expect(view.container.textContent).toBe("highlighted");
    view.rerender(
      <CodePaneSurface>
        <pre>plain again</pre>
      </CodePaneSurface>,
    );
    expect(view.container.textContent).toBe("plain again");
  });
});
