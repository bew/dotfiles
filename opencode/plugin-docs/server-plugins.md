# Server plugins

The non-terminal side of plugins.
This build only needed a no-op server entry, so this page is pointers rather than notes.

- The server entry imports `Plugin` from `@opencode/plugin` and default-exports `Plugin.define({ id, setup })`; discovery pairs it with a sibling `tui.tsx`.
- The no-op entry exists only so directory discovery finds the plugin beside its TUI entry, e.g. `../plugins/ui-tester/index.ts`.
- Server plugins cover hooks, tool transforms, and server-side context.
  The full surface is the V2 guide at `https://opencode.ai/v2/docs/build/plugins`.
- A local example of a server plugin with a tool transform is `../plugins/git-track-new-file/`, which registers the `git_track_new_file` tool through a tool transform.
- For custom methods and events shared with other plugins or clients, see `https://opencode.ai/v2/docs/build/plugins/rpc`.

## Tool authoring

- Tools take Code Mode options under `options.codemode`: `{ pinned?, description?, input?, output?, idempotent? }`.
  `pinned` keeps the tool in the model's catalog without a `search` lookup;
  the top-level `options.pinned` works but is deprecated and slated for removal.
- A Code Mode tool keeps the root `description` short and puts the agent's trigger rules in
  `options.codemode.description`, which replaces the root text in the catalog when set.
- A tool that should be a direct call instead — one whose correctness needs its full rules in
  view every request — sets `options.codemode: false`; the rules then go in the root
  `description` (`../plugins/git-track-new-file/` is the example).
- `execute` receives a `ToolContext` (from `@opencode/plugin/promise/tool`) with a `readonly signal: AbortSignal`.
  Reading it opts the tool into cooperative stop; thread it into interruptible work
  (`git-track-new-file` passes `context.signal` to its `execFile` calls).
