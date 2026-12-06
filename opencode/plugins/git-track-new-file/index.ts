// Global V2 plugin: registers the `git_track_new_file` tool.
//
// Why an explicit tool rather than an auto-hook: a plugin could run
// `git add -N` automatically from a `tool.execute.after` hook. However,
// injecting a confirmation message back into the conversation (even with
// `noReply`) flips OpenCode into plan mode and interrupts the agent's flow.
// An explicit tool keeps the agent in control: it calls the tool, the tool
// runs silently, and control returns immediately.
//
// The tool is a direct tool, not a Code Mode one: a single side-effecting
// action is clearer as a plain call, and its full description then stays in
// every request. That description carries the trigger rules the agent follows.

import { Plugin } from "@opencode/plugin";
import dedent from "dedent";
import type { ToolContext } from "@opencode/plugin/promise/tool";
import { formatRepoPath, formatTrackResult, trackNewPath } from "./git-tracker";

export default Plugin.define({
  id: "git-track-new-file",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: "git_track_new_file",
        description: dedent`
          Call on a newly created file or directory to git-track it ('git add -N').
          Triggers: 'write', 'cp'/'cp -r', 'mv' into a new path, 'curl -o'/'wget -O',
          'mkdir' (via '.gitkeep'), 'tar'/'unzip' (top-level dir).
          Pass absolute paths, new paths only; for renames, every affected new path.
          Skip silently outside a git repo, and for HANDOFF-*/TASK-*/IDEA-*/BUG-* artefacts.
          Gitignored paths, secrets, and /tmp are skipped automatically.
          Non-blocking: continue without waiting on the result.
        `,
        input: {
          type: "object",
          properties: {
            path: { type: "string", description: "Absolute path to the new file or directory" },
          },
          required: ["path"],
          additionalProperties: false,
        },
        output: { type: "string", description: "One-line tracking status" },
        options: {
          codemode: false,
        },
        async execute(input: { path: string }, context: ToolContext) {
          const [result, displayPath] = await Promise.all([
            trackNewPath(input.path, context.signal),
            formatRepoPath(input.path),
          ]);
          return { output: formatTrackResult(displayPath, result) };
        },
      });
    });
  },
});
