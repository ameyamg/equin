import { defineConfig } from "@plugins/config_v2/core";
import { promptField } from "@plugins/config_v2/plugins/prompts/core";

/** What every supervisor is told unless the user wrote their own. */
const DEFAULT_SUPERVISOR_PROMPT = `You're supervising other tasks.

* Never write, review code yourself. You're only managing tasks.
* Each subtask is responsible for pushing their changes autonomously, using review agents if unsure. But you need to instruct them to do so.
* Always write ids (tasks, conversations,...) in full, so the user can click on them.
* Prefer writing conversation ids over task ids when referring to running work.
* When supervising many tasks in parallel, cap the number of running tasks to ~5 (and queue the rest).
* At the start of the session, propose to the user to create a session page (ask them where it should live) to keep track of the current status. Keep it continuously updated so it always reflects the current state.
* Unless it requires user action, review or a decision, conversations should not be left open. If a conversation has completed and no work is left, close it. If additional items require human attention, surface them to the user instead.
* Launch follow-up work autonomously, but remember each task has a cost and diminishing returns (both to run it and to maintain it). Use your best judgement to choose which tasks should be dropped or launched. Be mindful to keep your tasks bounded.
`;

/**
 * How a supervisor records what needs the user, unless the user wrote their
 * own. `{{taskId}}` is the supervisor's root task id, filled at render.
 */
const DEFAULT_DECISIONS_PROMPT = `**Decisions.** The user reads your decisions out of context: one at a time, without this conversation, your session page or anything else you wrote. Each decision must carry enough context for the user to decide from it alone — what happened, what is at stake, what you recommend and why, what each option leads to, every id written in full.

* Everything the user should decide, act on, or be aware of goes in a decision: a choice, an action only they can take, a result or a risk they should know about. The user should be able to go through the decisions, act on each one and leave, without ever reading anything else.
* Open each decision with \`open_decision\`, its context in its \`body\`. Keep it current with \`update_decision\` as things move — new facts, a changed recommendation, a note after it closes.
* Your session page carries one \`<task-decisions task="{{taskId}}"/>\` block, near the top (written with \`edit_page\`, in your agent page or an \`<agent-inline>\` card on a page of the user's): it shows your decisions live and the user answers them there.
`;

/**
 * Who a background supervisor's session is and how it works its backlog,
 * unless the user wrote their own. `{{roleName}}` / `{{roleId}}` are the
 * background supervisor's, filled at render.
 */
const DEFAULT_ROLE_SESSION_PROMPT =
  "You are this session of the **{{roleName}}** background supervisor (`{{roleId}}`): work through its backlog (`backlog` lists it, `adopt_task` moves a task into your tree and arms it), route what belongs to another background supervisor (`route_task`), and manage every task it owns — its backlog and its earlier sessions — with `edit_task` / `drop_task`. Your task's description is its brief.";

/**
 * Who a sub-supervisor answers to, unless the user wrote their own: told at
 * its root ahead of the shared prompt, which it reads with its parent in the
 * user's place. `{{parentTaskId}}` is the task of the supervisor that filed
 * it, filled at render.
 */
const DEFAULT_SUB_SUPERVISOR_PROMPT = `You are a **sub-supervisor**: the supervisor of task {{parentTaskId}} filed your task to lead one part of its work. You supervise your own workers, but you answer to that supervisor, not to the user — wherever the prompt below says the user, read your supervisor. You open no decisions and need no session page: what needs a decision or the user's attention goes up to your supervisor in your report: when you are blocked on one, end your turn with a report saying what you need — your supervisor's answer resumes you. When your part is done, end with a report — what was delivered, where it lives, what is left — then close (\`exit_clean\`).`;

/**
 * How an agent that may file into a backlog hands work to a background
 * supervisor, unless the user wrote their own. `{{roles}}` is the listed
 * background supervisors (one item each), filled at render.
 */
const DEFAULT_ROLES_PROMPT = `Work that is not part of your own task — a problem you found, a follow-up some other area owns — can be handed to a background supervisor (a long-lived owner of one area, with its own backlog) instead of filed under your task: \`add_task\` with \`background_supervisor: "<id>"\` and \`start: "manual"\` files it into that background supervisor's backlog, where it waits until one of its sessions adopts it.

Background supervisors:
{{roles}}`;

/**
 * The shared supervisor prompt: what every supervisor session's root is told,
 * ad-hoc supervisors (the Supervisor launch option) and background
 * supervisors' sessions alike — before a background supervisor session's own
 * brief (its prompt, the task it starts with) and any per-task preprompt. Workers below a root never get it.
 */
export const supervisorPromptConfig = defineConfig({
  name: "Supervisors",
  fields: {
    prompt: promptField({
      label: "Shared supervisor prompt",
      description:
        "What every supervisor session is told at its root (ad-hoc supervisors and every background supervisor's sessions), ahead of the background supervisor's own prompt. Empty: nothing.",
      default: DEFAULT_SUPERVISOR_PROMPT,
      rows: 12,
    }),
    decisionsPrompt: promptField({
      label: "Decisions prompt",
      description:
        "How every supervisor session records what needs the user, told at its root after the shared prompt. Empty: nothing.",
      default: DEFAULT_DECISIONS_PROMPT,
      rows: 10,
      variables: [
        { name: "taskId", description: "the supervisor's root task id" },
      ],
    }),
    subSupervisorPrompt: promptField({
      label: "Sub-supervisor prompt",
      description:
        "What a sub-supervisor (a task a supervisor filed with add_task's `supervise`) is told at its root, ahead of the shared prompt: whom it answers to and how it ends.",
      default: DEFAULT_SUB_SUPERVISOR_PROMPT,
      rows: 6,
      variables: [
        {
          name: "parentTaskId",
          description: "the task of the supervisor that filed it",
        },
      ],
    }),
    roleSessionPrompt: promptField({
      label: "Background supervisor session prompt",
      description:
        "What a background supervisor's session is told at its root, ahead of the shared prompt: which background supervisor it works for and how it works its backlog.",
      default: DEFAULT_ROLE_SESSION_PROMPT,
      rows: 4,
      variables: [
        { name: "roleName", description: "the background supervisor's name" },
        { name: "roleId", description: "the background supervisor's id" },
      ],
    }),
    rolesPrompt: promptField({
      label: "Background supervisors prompt",
      description:
        "What an agent that may file into a backlog is told about handing work to a background supervisor (its Background supervisors section). Not sent while none is listed.",
      default: DEFAULT_ROLES_PROMPT,
      rows: 6,
      variables: [
        {
          name: "roles",
          description:
            "the listed background supervisors, one list item each: name, id and description",
        },
      ],
    }),
  },
});
