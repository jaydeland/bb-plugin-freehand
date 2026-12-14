// Make bb's ACP bridge queue a mid-turn message until the running prompt ends.
// The stock bridge sends session/cancel on turn/steer, which kills Freehand's turn; its drain
// loop already sends queued inputs after the prompt finishes, so dropping the cancel is enough.
// Idempotent: run before every build. Fails loudly if the SDK changes shape.
import { readFileSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const sdkDist = join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "@get-bb", "plugin-sdk", "dist");
const MARK = "/* freehand: steer queues until the turn ends */";

export const edits = [
  {
    from: `          if (session.queuedInputs.length > 0) {\n            requestSteerCancel(session);\n          }\n`,
    to: `          ${MARK}\n`,
  },
  {
    from: `      requestSteerCancel(session);\n      sendResult(request.id, { threadId: params.threadId });\n`,
    to: `      ${MARK}\n      sendResult(request.id, { threadId: params.threadId });\n`,
  },
];

export function patchSource(src) {
  if (src.includes(MARK)) return src;
  let out = src;
  for (const { from, to } of edits) {
    const count = out.split(from).length - 1;
    if (count !== 1) throw new Error(`patch-acp-steer: expected 1 match, found ${count}. Recheck the SDK version.`);
    out = out.replace(from, to);
  }
  return out;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (isMain) {
  let found = 0;
  for (const name of ["provider-bridge-acp.js", "provider-bridge-acp-next.js"]) {
    const file = join(sdkDist, name);
    if (!existsSync(file)) continue;
    found++;
    const src = readFileSync(file, "utf8");
    const out = patchSource(src);
    if (out !== src) writeFileSync(file, out);
    console.log(`patch-acp-steer: ${name} ${out === src ? "already patched" : "patched"}`);
  }
  if (found === 0) {
    console.error(`patch-acp-steer: no bridge files found in ${sdkDist}. Run npm install or recheck the SDK version.`);
    process.exit(1);
  }
}
