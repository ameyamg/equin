import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { tagsField } from "@plugins/fields/plugins/tags/plugins/config/core";
import { liveCollection } from "@plugins/network/plugins/live/core";
import { defineExtensionShape } from "@plugins/infra/plugins/entity-extensions/core";
import { tasksEntityRef } from "./entity-refs";

/**
 * Every task's EFFECTIVE mandate: the id of the named mandate it runs under —
 * its own `mandate_ref`, else its nearest ancestor's (nearest wins) — and the
 * task it comes from (`sourceTaskId`: itself when it states one, so a reader
 * tells "set here" from "inherited"). One row
 * per task in `tasks_ext_mandate`, kept exact by tasks-core in the same
 * transaction as every write that can move it (a task created, re-filed, or a
 * mandate stated or cleared — `refreshEffectiveMandates`).
 *
 * EXPOSED to every list whose rows reach a task as `mandate`, so a list
 * filters and groups by it ("Mandate is Supervisor"). Its options are the
 * registered mandates, read live (the mandate plugin presents the field).
 * `sourceTaskId` is exposed as `mandateSource`: filtering on it reads the
 * tasks that inherit one task's mandate, stopping at any task below that
 * states its own. `chain` (exposed as `mandateChain`) is every task stating a
 * mandate from the tree's top down to the task's own source, so `hasAny:
 * [x]` on it reads x's WHOLE subtree, nested mandates included (a
 * supervisor's done-count chip). `stated` (exposed as `mandateStated`) marks
 * a task that states its own mandate (`sourceTaskId` is itself): a nested
 * supervisor's root, read without its tree.
 */
export const taskMandateShape = defineExtensionShape({
  key: "taskId",
  fields: {
    mandateId: textField({ label: "Mandate" }),
    // The task whose own `mandate_ref` is in effect: the task itself when it
    // states one, else the ancestor it inherits from.
    sourceTaskId: textField({ label: "Mandate source" }),
    // Every task stating a mandate on the way down from the tree's top to
    // this task's source, outermost first (a jsonb array, so the filter
    // language's `hasAny` reads it).
    chain: tagsField({ label: "Mandate chain" }),
    // Whether this task states its own mandate (`sourceTaskId` is itself).
    stated: boolField({ label: "States its mandate", default: false }),
  },
  exposes: {
    parent: tasksEntityRef,
    name: "mandate",
    // `sourceTaskId` too, so a list can read a whole mandate tree at once
    // ("every task under this supervisor", however deep): each task in it
    // names the root it inherits from, a nested restatement starting its own.
    fields: {
      mandateId: { as: "mandate" },
      sourceTaskId: { as: "mandateSource" },
      chain: { as: "mandateChain" },
      stated: { as: "mandateStated" },
    },
  },
});

/**
 * One task's effective mandate, read by id (`useLive(taskMandates, { id })`):
 * the task detail's Mandate row. Lookup-only — a list reads the exposed
 * `mandate` field instead.
 */
export const taskMandates = liveCollection("task-mandates", {
  from: taskMandateShape,
  id: "taskId",
});
