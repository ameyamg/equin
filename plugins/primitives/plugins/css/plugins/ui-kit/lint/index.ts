import classFieldMustBeBranded from "./class-field-must-be-branded";
import noGrouplessDropdownMenuLabel from "./no-groupless-dropdown-menu-label";
import noButtonShadow from "./no-button-shadow";
import noOutsideRing from "./no-outside-ring";

/**
 * Lint barrel for ui-kit. The root `eslint.config.ts` auto-discovers this default
 * export and registers each rule repo-wide as `error`.
 *
 * `no-groupless-dropdown-menu-label` bans a `DropdownMenuLabel` with no
 * `DropdownMenuGroup`/`DropdownMenuSection` ancestor — base-ui's `Menu.GroupLabel`
 * hard-crashes (#31) without a `Menu.Group` context. Use the `DropdownMenuSection`
 * primitive, which renders the group+label pair together.
 *
 * `class-field-must-be-branded` is the residual plug on the `ClassName` brand:
 * the brand relocates class literals into `cn()` only for fields that declare it,
 * so this rule requires a field NAMED for classes to be TYPED for them. It reads
 * annotation shapes and tokenizes nothing, so it takes no class-token walk and
 * stays an ordinary `rules` entry rather than a `classRules` factory.
 *
 * `no-button-shadow` bans a `shadow-*` on a `<Button>` / `<IconButton>`. A
 * shadow means the button floats over content, and most variants are
 * see-through there (`outline` is `input/30` in dark mode), so the content
 * shows behind the label. `variant="floating"` is the solid one. It reads
 * class tokens, so it is a `classRules` factory taking the shared walk.
 *
 * `no-outside-ring` bans a ring drawn outside the box — `ring-*` /
 * `ring-offset-*` / `outline-*` widths and arbitrary ring shadows in ANY
 * string of a file (not only a class attribute or `cn()`), ring box-shadows
 * and outward outlines in inline style objects and in CSS held in strings: they
 * paint past the border, so a scroller or any clipping ancestor cuts them. The
 * base focus ring, the `focus-ring*` / `focus-border*` and `state-ring*`
 * utilities (app.css) draw inside the box. Plugin stylesheets are checked by `ui-kit:no-outside-ring-css`
 * (`check/`); both read one classifier, `core/outside-ring.ts`. It is
 * `closed`: an exemption names its one site (an `eslint-disable-next-line`
 * with the reason), never a whole file.
 */
export default {
  name: "ui-kit",
  rules: {
    "class-field-must-be-branded": classFieldMustBeBranded,
    "no-groupless-dropdown-menu-label": noGrouplessDropdownMenuLabel,
  },
  classRules: {
    "no-button-shadow": noButtonShadow,
    "no-outside-ring": noOutsideRing,
  },
  // Per site only: a ring nothing clips is vouched for on its own line
  // (`// eslint-disable-next-line ui-kit/no-outside-ring -- <why>`), never by
  // a file-wide exempt/index.ts entry, under which a later ring in the same
  // file would pass unjudged (task-1796422979-g0husp).
  closed: ["no-outside-ring"],
};
