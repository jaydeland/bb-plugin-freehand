import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

const command = z.string().min(1).max(1024);
const keyProvider = z.enum(["anthropic", "openai"]);

const commandResult = z.object({ ok: z.boolean(), output: z.string() });

export const syncReportSchema = z.object({
  enabled: z.boolean(),
  freehandHome: z.string(),
  claudeHome: z.string(),
  instructions: z.enum(["written", "removed", "absent", "conflict", "none"]),
  linkedSkills: z.array(z.string()),
  skippedSkills: z.array(z.object({ name: z.string(), reason: z.string() })),
  removed: z.array(z.string()),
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
      .object({ command, provider: z.enum(["chatgpt", "anthropic", "openai"]) })
      .strict(),
    output: commandResult,
  },
  startChatgptSignIn: {
    input: z.object({ command }).strict(),
    output: z.object({ url: z.string().url().nullable(), output: z.string() }),
  },
  syncClaudeConfig: {
    input: z.object({ enabled: z.boolean() }).strict(),
    output: syncReportSchema,
  },
});
