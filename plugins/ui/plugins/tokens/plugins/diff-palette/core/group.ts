import { defineTokenGroup } from "@plugins/ui/plugins/theme-engine/core";

/**
 * The colours a diff is drawn in. Every diff surface (a two-way code diff, a
 * three-way merge review) reads these instead of picking its own tints.
 *
 * Two-way diff: an insertion and a deletion, each as a row tint (`Row`: the
 * whole changed line), a mark (`Mark`: the changed words inside it) and a
 * gutter tint (`Gutter`: the line-number cell beside it). The defaults are
 * GitHub's diff colours: solid on light, a translucent green / red over the
 * surface on dark.
 *
 * Three-way merge: each column highlighted against the common origin in its
 * side's hue: yours blue, theirs (the other change, e.g. an update's new
 * default) violet, merged green. A row tint and a word mark each; the light
 * values are the auto-merge review mock's (proto-1797676173-tc3fpv), the dark
 * ones the same hues translucent over the surface, as the two-way diff does.
 *
 * Every value is a fill under ink (`--foreground`), never ink itself, so the
 * row and mark tints stay light on light and low-alpha on dark.
 */
export const diffPaletteGroup = defineTokenGroup("diff-palette", {
  diffInsertRow: {
    default: "#e6ffec",
    darkDefault: "rgba(63, 185, 80, 0.15)",
    label: "Insertion row",
  },
  diffInsertMark: {
    default: "#abf2bc",
    darkDefault: "rgba(63, 185, 80, 0.4)",
    label: "Insertion mark",
  },
  diffInsertGutter: {
    default: "#ccffd8",
    darkDefault: "rgba(63, 185, 80, 0.3)",
    label: "Insertion gutter",
  },
  diffDeleteRow: {
    default: "#ffebe9",
    darkDefault: "rgba(248, 81, 73, 0.15)",
    label: "Deletion row",
  },
  diffDeleteMark: {
    default: "#ff9492",
    darkDefault: "rgba(248, 81, 73, 0.4)",
    label: "Deletion mark",
  },
  diffDeleteGutter: {
    default: "#ffd7d5",
    darkDefault: "rgba(248, 81, 73, 0.3)",
    label: "Deletion gutter",
  },
  diffYoursRow: {
    default: "#f1f6fe",
    darkDefault: "rgba(56, 139, 253, 0.12)",
    label: "Yours row",
  },
  diffYoursMark: {
    default: "#cfe0fb",
    darkDefault: "rgba(56, 139, 253, 0.35)",
    label: "Yours mark",
  },
  diffTheirsRow: {
    default: "#f6f2fd",
    darkDefault: "rgba(163, 113, 247, 0.12)",
    label: "Theirs row",
  },
  diffTheirsMark: {
    default: "#e2d6f8",
    darkDefault: "rgba(163, 113, 247, 0.35)",
    label: "Theirs mark",
  },
  diffMergedRow: {
    default: "#effaf2",
    darkDefault: "rgba(63, 185, 80, 0.12)",
    label: "Merged row",
  },
  diffMergedMark: {
    default: "#bfe8cb",
    darkDefault: "rgba(63, 185, 80, 0.35)",
    label: "Merged mark",
  },
});

export type DiffPaletteValues = {
  [K in keyof typeof diffPaletteGroup.schema]: string;
};
