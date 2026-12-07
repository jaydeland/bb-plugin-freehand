import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { syncAgentConfig, watchTargets } from "./config-sync.js";
import { freehandHostContract } from "./contract.js";
import { disposeSignIn, runFreehand, startChatgptSignIn, startCopilotSignIn } from "./host-auth.js";
import type { SourceToggles } from "./sources.js";
import { ConfigWatcher } from "./watch.js";

// bb's daemon runs the published ACP bridge, which launches `freehand acp`.
export { experimental_acpProviderBridge as experimental_providerBridge } from "@get-bb/plugin-sdk/provider-bridge/acp";

let toggles: SourceToggles = { claude: false, codex: false };

/** Syncs again with the last toggles when a Claude or Codex source file changes on this host. */
const watcher = new ConfigWatcher(() => {
  try {
    sync(toggles);
  } catch (error) {
    console.warn(`freehand: config sync after a file change failed: ${String(error)}`);
  }
});

function sync(next: SourceToggles) {
  toggles = next;
  const report = syncAgentConfig(next);
  if (next.claude || next.codex) watcher.update(watchTargets(next));
  else watcher.close();
  return report;
}

export default experimental_defineHostEntry({
  contract: freehandHostContract,
  handlers: {
    status: ({ command }) => runFreehand(command, ["status"]),
    // The key goes to Freehand on stdin, never in argv, and the plugin keeps no copy.
    saveApiKey: ({ command, provider, key, makeDefault }) =>
      runFreehand(command, ["login", provider, ...(makeDefault ? ["--default"] : [])], {
        stdin: `${key}\n`,
      }),
    signOut: ({ command, provider }) => runFreehand(command, ["logout", provider]),
    startChatgptSignIn: ({ command }) => startChatgptSignIn(command),
    startCopilotSignIn: ({ command, makeDefault }) => startCopilotSignIn(command, makeDefault),
    syncAgentConfig: (next) => sync(next),
  },
  dispose: () => {
    watcher.close();
    return disposeSignIn();
  },
});
