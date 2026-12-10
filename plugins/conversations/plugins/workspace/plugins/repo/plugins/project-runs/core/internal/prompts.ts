import { defineConfig } from "@plugins/config_v2/core";
import { promptField } from "@plugins/config_v2/plugins/prompts/core";

/**
 * What an agent working IN a registered project (a `repo` workspace) is told
 * about equin's protocol (the `project-protocol` system-prompt section): it
 * loads the project's own CLAUDE.md, never equin's, so the manifest, the
 * result contract and the two tools must reach it from here. A prompt the
 * user edits (Settings → Config).
 */
export const projectProtocolPromptsConfig = defineConfig({
  name: "agent-instructions",
  fields: {
    protocol: promptField({
      label: "Project protocol",
      description:
        "Told to an agent working in a registered external repository: what its .equin/project.json declares, how to run those commands, the structured-result contract and how work lands.",
      default: `You are working in {{project}}, an external repository registered in equin (your checkout: {{checkout}}). equin runs its commands under the machine's shared CPU grants and records every run.

- \`{{projectFile}}\` declares the commands equin runs for it: \`{ "commands": { "<name>": ["<executable>", "<arg>", …] } }\` (also a bare path, or \`{ "argv": […], "units": 1-4, "timeoutMinutes": N }\`). Each is executed directly, without a shell, from the checkout's root. \`check\` is the one a land runs. Declared now: {{commands}}.
- The same file may make the project an app in equin (its own app in the rail, with a Play button): \`"app": { "name": "…", "icon": "<Material Symbols name>", "dir": "<web export folder>", "build": "<a command name declared under commands>" }\` (only \`dir\` required). Play serves \`dir\`'s \`index.html\`, cross-origin isolated; Build runs the \`build\` command like any other.
- Run a declared command with \`{{runTool}}\` rather than running its script yourself: it waits for a CPU grant, records the run and answers with its verdict. A long run answers with a run id instead: call \`{{runTool}}\` again with that \`runId\` to keep waiting.
- A command MAY write a structured result, JSON, to the file the \`{{resultEnv}}\` environment variable names: \`{ "summary": "…", "steps": [{ "name": "…", "ok": true, "detail": "…" }], "tests": { "passed": 0, "failed": 0, "skipped": 0 }, "artifacts": [{ "path": "…", "label": "…" }] }\` (only \`summary\` required). The exit code stays the verdict; the result is what the run shows instead of a log tail. A file that is not this shape fails the run.
- Land finished work with \`{{landTool}}\`: one commit, rebased onto main, checked with \`check\`, then main fast-forwarded.`,
      rows: 12,
      variables: [
        { name: "project", description: "the project's name" },
        { name: "checkout", description: "the agent's checkout (absolute)" },
        {
          name: "projectFile",
          description: "the manifest's path in the repository",
        },
        {
          name: "commands",
          description:
            "the commands the checkout's manifest declares, each with its command line (or why none can be read)",
        },
        {
          name: "resultEnv",
          description: "the environment variable naming the result file",
        },
        {
          name: "runTool",
          description: "the tool that runs a declared command",
        },
        { name: "landTool", description: "the tool that lands the work" },
      ],
    }),
  },
});
