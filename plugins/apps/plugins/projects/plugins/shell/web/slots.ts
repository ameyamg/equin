import type { ComponentType } from "react";
import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";
import type { ProjectView } from "@plugins/apps/plugins/projects/plugins/family/core";

/** A registered project, as a section of its app is handed it. */
export type RegisteredProjectView = Extract<ProjectView, { kind: "project" }>;

/** One section of a project's app (the overview, Play, later its runs). */
export interface ProjectSectionContribution {
  id: string;
  component: ComponentType<{ project: RegisteredProjectView }>;
}

export const Projects = {
  /** The sections of a project's app page, top to bottom. */
  Section: defineRenderSlot<ProjectSectionContribution>({
    docLabel: (s) => s.id,
  }),
};
