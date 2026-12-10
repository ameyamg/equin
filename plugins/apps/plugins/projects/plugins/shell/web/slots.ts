import type { ComponentType } from "react";
import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";
import type { ProjectView } from "@plugins/apps/plugins/projects/plugins/family/core";

/** A registered project, as a section of its page is handed it. */
export type RegisteredProjectView = Extract<ProjectView, { kind: "project" }>;

/** One section of a project's page (the overview, Play, its runs). */
export interface ProjectSectionContribution {
  id: string;
  component: ComponentType<{ project: RegisteredProjectView }>;
}

export const Projects = {
  /** The sections of a project's page in Debug → Projects, top to bottom. */
  Section: defineRenderSlot<ProjectSectionContribution>({
    docLabel: (s) => s.id,
  }),
  /**
   * The sections of a project's own app page — what its tile opens while
   * its game cannot open (not built yet, or no content host here), top to
   * bottom, above the link to its page in Debug.
   */
  AppSection: defineRenderSlot<ProjectSectionContribution>({
    docLabel: (s) => s.id,
  }),
};
