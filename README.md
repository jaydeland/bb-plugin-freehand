# bb-plugin-freehand

A bb plugin that adds [Microsoft Freehand](https://github.com/microsoft/FreeHand) as an agent provider.
bb runs Freehand through its published ACP bridge, which launches `freehand acp`.

## Requirements

- Freehand with the `acp` command. The PyPI release 0.1.3 does not have it. Install from `main`:

  ```bash
  uv tool install --force --python 3.12 git+https://github.com/microsoft/FreeHand
  freehand login
  ```

- bb 0.51 or later.

## Install

```bash
npm install
bb plugin build
bb plugin install . --yes
```

Pick **Freehand** in the new-thread provider picker.

## Settings

| Setting | Flag | Default |
|---|---|---|
| Freehand executable | (command) | `freehand` |
| Model provider | `--provider` | Freehand config |
| Model | `--model` | Freehand config |
| API base URL | `--api-base` | Freehand config |

| Use Claude config in Freehand sessions | (see below) | off |

Flags go before `acp`, as Freehand requires.

## Sign-in section

The plugin's settings page has a **Freehand sign-in** section. For the host you pick, it can:

- Show `freehand status`.
- Start **Sign in with ChatGPT** (`freehand login chatgpt --no-browser`). The sign-in page returns to
  `127.0.0.1:1455` on the host, so open the link in a browser on that machine.
- Start **Sign in with Copilot** (`freehand login copilot --no-browser`). This is GitHub's device flow: the
  section shows the code and the link, and you can enter the code in any browser. The host needs Freehand with
  Copilot support: `uv tool install --python 3.12 "freehand-ai[copilot] @ git+https://github.com/microsoft/FreeHand"`.
  The first sign-in downloads the Copilot runtime. If the code does not show in about 20 s, select the button again.
- Save an Anthropic or OpenAI API key. bb sends the key to `freehand login <provider>` on stdin. Freehand saves it
  in `~/.freehand/auth.json`. The plugin keeps no copy, and the key is not in the command line or the bb timeline.
- Sign out or remove a saved key.

## Claude config toggle

When **Use Claude config in Freehand sessions** is on, the plugin does this on each connected host:

- It writes `~/.freehand/AGENTS.md` from `~/.claude/CLAUDE.md`, with Claude's `@path` imports put inline.
  Freehand does not read `@` imports.
- It links each `~/.claude/skills/<name>` into `~/.freehand/skills/`.
- It adds Claude's user MCP servers (`mcpServers` in `~/.claude.json`) to `mcp_servers` in
  `~/.freehand/config.json`. Stdio servers and HTTP servers with headers are copied, with their `env` and
  `headers`, and the file is made private (mode 0600). HTTP servers without headers use an OAuth sign-in in
  Claude, and SSE servers use a transport that Freehand does not have, so the plugin skips them. Project-scope
  servers are not copied.

It does not change an `AGENTS.md`, a skill or an MCP server that it did not make, and it keeps the other
settings in `config.json`. When you turn it off, it removes only what it
added. The copy is made again when the plugin loads and when you select **Sync now**. `FREEHAND_HOME` and
`CLAUDE_CONFIG_DIR` change the two folders.

## Limits

- Freehand has no sandbox and no approval prompts, so the provider offers only the `full` permission mode.
- Freehand's ACP does not expose model or mode selectors yet. Use the settings above.
- Fork, compaction, rename and archive are off.

## Tests

```bash
npm install --legacy-peer-deps   # npm 10 fails on the SDK's peer deps without it
npm test
```

`test/provider-bridge.conformance.test.ts` runs bb's conformance suite against the real ACP bridge. It launches
`test/fixtures/fake-freehand.mjs` with the plugin's own launch spec. The fork checks are expected to fail, because
Freehand has no `session/fork` and the plugin declares `fork: "none"`.
