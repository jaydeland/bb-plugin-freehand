---
name: freehand-provider
description: Run, configure or troubleshoot the Freehand agent provider in bb (Microsoft Freehand over ACP).
---

# Freehand provider

The plugin registers provider id `freehand`. bb starts `freehand [--provider P] [--model M] [--api-base URL] acp`.

- Set the executable, provider, model and API base in the plugin settings. Empty values use Freehand's own config.
- "unauthenticated": run `freehand login` on the host, then reload.
- `freehand acp` prints the usage text: Freehand is too old. Install from main:
  `uv tool install --force --python 3.12 git+https://github.com/microsoft/FreeHand`.
- Freehand runs commands with the user's permissions and does not ask first.
