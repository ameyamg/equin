import { describe, expect, test } from "bun:test";
import { figureMarkup, figureProblem } from "./figure";

const ok = `<svg width="100" height="50" viewBox="0 0 100 50"><g><path d="M0 0H10" stroke="var(--ink)" stroke-width="1.5"/><text x="5" y="9" class="k">σ₁ &amp; u</text></g><circle cx="3" cy="3" r="2" fill="color-mix(in srgb, var(--fill) 14%, transparent)" style="fill:var(--fill)"/></svg>`;

describe("figureProblem", () => {
  test("shapes and text coloured by variables pass", () => {
    expect(figureProblem(ok)).toBeNull();
  });

  test("what could run or fetch is refused", () => {
    for (const bad of [
      `<svg><script>alert(1)</script></svg>`,
      `<svg onload="alert(1)"></svg>`,
      `<svg><a href="x"><text>t</text></a></svg>`,
      `<svg><rect fill="url(https://x/y)"/></svg>`,
      `<svg><rect style="fill:u\\72l(x)"/></svg>`,
      `<svg><foreignObject></foreignObject></svg>`,
      `<svg><!-- c --></svg>`,
      `<svg><image href="x"/></svg>`,
      `<svg><rect fill=red/></svg>`,
      // A character reference spells what the checks refuse.
      `<svg style="fill:u&#114;l(https://x/p.png)"></svg>`,
      `<svg><rect fill="u&#x72;l(x)"/></svg>`,
      // Fetches without url(.
      `<svg style="fill:image-set('https://x/p.png' 1x)"></svg>`,
      `<svg><rect fill="image-set(x 1x)"/></svg>`,
      // Placed over the page, or by a class of the app.
      `<svg style="position:fixed;inset:0;z-index:9"></svg>`,
      `<svg style="fill:var(--ink);width:100vw"></svg>`,
      `<svg class="fixed inset-0"></svg>`,
      `<svg xmlns="http://evil.example/ns"></svg>`,
    ])
      expect(figureProblem(bad)).not.toBeNull();
  });

  test("the namespace, the two label styles and paint declarations pass", () => {
    expect(
      figureProblem(
        `<svg xmlns="http://www.w3.org/2000/svg"><text class="k a" style="fill: var(--far); font-weight: 700" transform="rotate(-45 118 52)">t</text></svg>`,
      ),
    ).toBeNull();
  });

  test("balanced <svg> roots, side by side when several", () => {
    expect(figureProblem(`<svg></svg><svg></svg>`)).toBeNull();
    expect(figureProblem(`<svg><g></svg>`)).not.toBeNull();
    expect(figureProblem(`<g></g>`)).not.toBeNull();
    expect(figureProblem(`hi<svg></svg>`)).not.toBeNull();
    expect(figureProblem(`<svg><text>a < 0</text></svg>`)).toBeNull();
    expect(figureProblem(`<svg><text>a <b</text></svg>`)).not.toBeNull();
  });
});

describe("figureMarkup", () => {
  test("the figure's variables move into the face's namespace, nothing else", () => {
    expect(
      figureMarkup(
        `<path stroke="var(--accent)" fill="color-mix(in srgb, var(--fill) 14%, transparent)" style="fill:var(--muted-foreground)"/>`,
      ),
    ).toBe(
      `<path stroke="var(--fig-accent)" fill="color-mix(in srgb, var(--fig-fill) 14%, transparent)" style="fill:var(--muted-foreground)"/>`,
    );
  });
});
