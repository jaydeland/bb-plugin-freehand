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

Flags go before `acp`, as Freehand requires. Keep API keys in Freehand's own login, not in settings.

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
