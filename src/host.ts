import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { syncClaudeConfig } from "./claude-sync.js";
import { freehandHostContract } from "./contract.js";
import { disposeSignIn, runFreehand, startChatgptSignIn, startCopilotSignIn } from "./host-auth.js";

// bb's daemon runs the published ACP bridge, which launches `freehand acp`.
export { experimental_acpProviderBridge as experimental_providerBridge } from "@get-bb/plugin-sdk/provider-bridge/acp";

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
    syncClaudeConfig: ({ enabled }) => syncClaudeConfig(enabled),
  },
  dispose: disposeSignIn,
});
