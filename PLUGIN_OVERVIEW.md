## What you get

- **Freehand** in the bb new-thread provider picker. bb starts `freehand acp` on the host and streams the turns into the thread.
- A **Freehand sign-in** section on the plugin settings page. For the host you pick, it shows `freehand status`, starts **Sign in with ChatGPT** or **Sign in with Copilot**, and saves or removes an Anthropic or OpenAI API key. bb sends the key to `freehand login` on stdin. The plugin keeps no copy, and the key does not appear in the command line or the thread timeline.
- Settings for the Freehand executable, the model provider, the model, and the API base URL.
- Optional **Use Claude config** and **Use Codex config** toggles. Each one writes `~/.freehand/AGENTS.md` from your instructions, links your skills into `~/.freehand/skills/`, and adds your user MCP servers to Freehand. When both are on, Claude wins a name clash. A token setting becomes a `${NAME}` template that Freehand fills from the environment, so no secret is copied.
- The host watches the source files and syncs again about one second after you change one. When you turn a toggle off, the plugin removes only what it added.
- Skills are symlinks on macOS and Linux, and junctions on Windows, so no admin rights are needed.

## Requirements

- bb 0.51 or later.
- Freehand with the `acp` command, installed on each host that runs threads. The PyPI release 0.1.3 does not have this command. Install Freehand from `main` with `uv tool install --python 3.12 git+https://github.com/microsoft/FreeHand`.
- A ChatGPT or GitHub Copilot account, or an Anthropic or OpenAI API key. The model provider bills its own usage.

## Limits

- Freehand has no sandbox and no approval prompts. The provider offers only the full-access permission mode.
- Freehand ACP does not expose model or mode selectors yet. Use the plugin settings instead.
- Thread fork, compaction, rename, and archive are not available.
- MCP servers that need an OAuth sign-in, and SSE servers, are not copied, because Freehand does not support them.
