import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/**
 * The positioning inputs a floating panel reads (`POPOVER_WIDTH` /
 * `POPOVER_MAX_HEIGHT` roles): the names base-ui's Positioner publishes, which
 * `FloatingSurface`'s `size` middleware and the centred dialog popup write
 * too. All `subtree`: base-ui writes them on its POSITIONER and the panel
 * inside reads them from there, inherited, so ours must inherit the same way.
 * `[data-overlay-panel] > *` in `app.css` stops them at the panel box, so a
 * reposition restyles the panel and nothing below it.
 */
export const availableWidthVar = defineScriptVar({
  name: "--available-width",
  reach: "subtree",
  why: "base-ui's Positioner writes the same name on the positioner and the panel inside reads it inherited (POPOVER_WIDTH roles); app.css's [data-overlay-panel] > * cut stops it at the panel",
});

export const availableHeightVar = defineScriptVar({
  name: "--available-height",
  reach: "subtree",
  why: "base-ui's Positioner writes the same name on the positioner and the panel inside reads it inherited (POPOVER_MAX_HEIGHT clamp); app.css's [data-overlay-panel] > * cut stops it at the panel",
});

export const anchorWidthVar = defineScriptVar({
  name: "--anchor-width",
  reach: "subtree",
  why: "base-ui's Positioner writes the same name on the positioner and the panel inside reads it inherited (the anchor width roles); app.css's [data-overlay-panel] > * cut stops it at the panel",
});

export const anchorHeightVar = defineScriptVar({
  name: "--anchor-height",
  reach: "subtree",
  why: "base-ui's Positioner publishes the same name on the positioner for the panel inside, inherited; app.css's [data-overlay-panel] > * cut stops it at the panel",
});
