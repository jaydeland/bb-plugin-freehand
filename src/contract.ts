import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

const command = z.string().min(1).max(1024);
const keyProvider = z.enum(["anthropic", "openai"]);

const commandResult = z.object({ ok: z.boolean(), output: z.string() });

const source = z.enum(["claude", "codex"]);
const named = z.object({ name: z.string(), source });
const skippedItem = named.extend({ reason: z.string() });

export const syncTogglesSchema = z.object({ claude: z.boolean(), codex: z.boolean() }).strict();

export const syncReportSchema = z.object({
  claude: z.boolean(),
  codex: z.boolean(),
  freehandHome: z.string(),
  claudeHome: z.string(),
  codexHome: z.string(),
  instructions: z.enum(["written", "removed", "absent", "conflict", "none"]),
  instructionsSource: source.nullable(),
  linkedSkills: z.array(named),
  skippedSkills: z.array(skippedItem),
  removed: z.array(z.string()),
  mcp: z.object({
    linked: z.array(named),
    skipped: z.array(skippedItem),
    removed: z.array(z.string()),
    error: z.string().optional(),
  }),
});
export type SyncReport = z.infer<typeof syncReportSchema>;

/** RPC served by the plugin's `bb.host` entry, on the machine where Freehand runs. */
export const freehandHostContract = defineRpcContract({
  status: {
    input: z.object({ command }).strict(),
    output: commandResult,
  },
  saveApiKey: {
    input: z
      .object({
        command,
        provider: keyProvider,
        key: z.string().min(8).max(512),
        makeDefault: z.boolean(),
      })
      .strict(),
    output: commandResult,
  },
  signOut: {
    input: z
      .object({ command, provider: z.enum(["chatgpt", "copilot", "anthropic", "openai"]) })
      .strict(),
    output: commandResult,
  },
  startCopilotSignIn: {
    input: z.object({ command, makeDefault: z.boolean() }).strict(),
    output: z.object({ url: z.string().url().nullable(), code: z.string().nullable(), output: z.string() }),
  },
  startChatgptSignIn: {
    input: z.object({ command }).strict(),
    output: z.object({ url: z.string().url().nullable(), output: z.string() }),
  },
  syncAgentConfig: {
    input: syncTogglesSchema,
    output: syncReportSchema,
  },
});
