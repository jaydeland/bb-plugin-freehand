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
| Use Codex config in Freehand sessions | (see below) | off |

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

## Claude and Codex config toggles

Each toggle shares one agent config with Freehand on each connected host.

| | **Use Claude config** | **Use Codex config** |
|---|---|---|
| Instructions to `~/.freehand/AGENTS.md` | `~/.claude/CLAUDE.md`, with its `@path` imports put inline (Freehand does not read `@` imports) | `~/.codex/AGENTS.override.md`, or `~/.codex/AGENTS.md` |
| Skills linked into `~/.freehand/skills/` | Each `~/.claude/skills/<name>` | Each `~/.codex/skills/<name>`, but not Codex's built-in `.system` skills |
| MCP servers added to `mcp_servers` in `~/.freehand/config.json` | User servers in `mcpServers` of `~/.claude.json` | User servers in `[mcp_servers]` of `~/.codex/config.toml` |

MCP servers:

- Stdio servers are copied with their `args`, `env` and `cwd`. HTTP servers with headers are copied with their
  headers, and the file is made private (mode 0600).
- Codex token settings become `${NAME}` header templates, which Freehand fills from the environment:
  `bearer_token_env_var = "T"` becomes `Authorization: Bearer ${T}`, and each `env_http_headers` entry becomes
  `${VAR}`. The plugin does not copy the secret.
- The plugin skips HTTP servers without headers (they use an OAuth sign-in, which Freehand does not have), SSE
  servers, and Codex servers with `enabled = false`. Project-scope servers are not copied.

When both toggles are on, Claude wins: Claude's `CLAUDE.md` becomes `AGENTS.md`, and a Codex skill or MCP server
with the same name as a Claude one is skipped. **Sync now** lists each skipped item and the reason.

The plugin does not change an `AGENTS.md`, a skill or an MCP server that it did not make, and it keeps the other
settings in `config.json`. When you turn a toggle off, the plugin removes only what it added from that source.

### When the copy is made

The plugin syncs when it loads, when a toggle changes, and when you select **Sync now**. While a toggle is on,
the host also watches the source files: `CLAUDE.md` and each file that it imports, `~/.claude.json`,
`~/.claude/skills/`, and `AGENTS.md`, `AGENTS.override.md`, `config.toml` and `skills/` in `~/.codex`. A change
starts a new sync after 750 ms without more changes. The plugin rewrites a file or a link only when its content
or target changed.

`FREEHAND_HOME`, `CLAUDE_CONFIG_DIR` and `CODEX_HOME` change the three folders.

### Links on macOS, Linux and Windows

Skills are links, so Freehand always sees the current version of a skill. On macOS and Linux they are directory
symlinks. On Windows they are directory junctions, which do not need admin rights or Developer Mode. Instructions
and MCP servers are generated, not linked: Freehand cannot read `@` imports, and MCP servers are entries in a
file with a different shape.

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
