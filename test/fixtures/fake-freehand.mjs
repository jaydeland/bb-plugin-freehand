#!/usr/bin/env node
// Stand-in for the `freehand` CLI: checks the plugin's argv shape, then speaks ACP via bb's fake agent.
const args = process.argv.slice(2);
if (args.at(-1) !== "acp") {
  process.stderr.write(`fake-freehand: expected "acp" as the last argument, got ${JSON.stringify(args)}\n`);
  process.exit(2);
}
await import("./fake-acp-agent.mjs");
