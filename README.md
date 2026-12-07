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
- Save an Anthropic or OpenAI API key. bb sends the key to `freehand login <provider>` on stdin. Freehand saves it
  in `~/.freehand/auth.json`. The plugin keeps no copy, and the key is not in the command line or the bb timeline.
- Sign out or remove a saved key.

## Claude config toggle

When **Use Claude config in Freehand sessions** is on, the plugin does this on each connected host:

- It writes `~/.freehand/AGENTS.md` from `~/.claude/CLAUDE.md`, with Claude's `@path` imports put inline.
  Freehand does not read `@` imports.
- It links each `~/.claude/skills/<name>` into `~/.freehand/skills/`.

It does not change an `AGENTS.md` or a skill that it did not make. When you turn it off, it removes only what it
added. The copy is made again when the plugin loads and when you select **Sync now**. `FREEHAND_HOME` and
`CLAUDE_CONFIG_DIR` change the two folders. Claude's MCP servers are not copied.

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
