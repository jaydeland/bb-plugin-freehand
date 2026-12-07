## What you get

- **Freehand** in the bb new-thread provider picker. bb starts `freehand acp` on the host and streams the turns into the thread.
- A **Freehand sign-in** section on the plugin settings page. For the host you pick, it shows `freehand status`, starts **Sign in with ChatGPT**, and saves or removes an Anthropic or OpenAI API key. bb sends the key to `freehand login` on stdin. The plugin keeps no copy, and the key does not appear in the command line or the thread timeline.
- Settings for the Freehand executable, the model provider, the model, and the API base URL.
- An optional **Use Claude config in Freehand sessions** toggle. It writes `~/.freehand/AGENTS.md` from `~/.claude/CLAUDE.md` and links your Claude skills into `~/.freehand/skills/`. When you turn it off, it removes only the files that it added. It does not copy Claude MCP servers.

## Requirements

- bb 0.51 or later.
- Freehand with the `acp` command, installed on each host that runs threads. The PyPI release 0.1.3 does not have this command. Install Freehand from `main` with `uv tool install --python 3.12 git+https://github.com/microsoft/FreeHand`.
- A ChatGPT account, or an Anthropic or OpenAI API key. The model provider bills its own usage.

## Limits

- Freehand has no sandbox and no approval prompts. The provider offers only the full-access permission mode.
- Freehand ACP does not expose model or mode selectors yet. Use the plugin settings instead.
- Thread fork, compaction, rename, and archive are not available.
