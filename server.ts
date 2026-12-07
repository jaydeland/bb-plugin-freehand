import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { freehandHostContract, syncReportSchema } from "./src/contract.js";
import { freehandProviderDeclaration } from "./src/declaration.js";

const hostId = z.string().min(1).max(200);
const commandResult = z.object({ ok: z.boolean(), output: z.string() });

/** RPC the settings section calls. Every method runs on the host the user picked. */
export const rpcContract = defineRpcContract({
  listHosts: {
    input: z.null(),
    output: z.object({
      hosts: z.array(z.object({ id: z.string(), name: z.string(), connected: z.boolean() })),
      exposeClaudeConfig: z.boolean(),
    }),
  },
  status: { input: z.object({ hostId }).strict(), output: commandResult },
  saveApiKey: {
    input: z
      .object({
        hostId,
        provider: z.enum(["anthropic", "openai"]),
        key: z.string().min(8).max(512),
        makeDefault: z.boolean(),
      })
      .strict(),
    output: commandResult,
  },
  signOut: {
    input: z.object({ hostId, provider: z.enum(["chatgpt", "copilot", "anthropic", "openai"]) }).strict(),
    output: commandResult,
  },
  startCopilotSignIn: {
    input: z.object({ hostId, makeDefault: z.boolean() }).strict(),
    output: z.object({ url: z.string().nullable(), code: z.string().nullable(), output: z.string() }),
  },
  startChatgptSignIn: {
    input: z.object({ hostId }).strict(),
    output: z.object({ url: z.string().nullable(), output: z.string() }),
  },
  syncClaudeConfig: { input: z.object({ hostId }).strict(), output: syncReportSchema },
});

const HOST_POLL_INTERVAL_MS = 30_000;

/** Registers Microsoft Freehand (`freehand acp`) as a bb agent provider, with sign-in settings. */
export default async function freehandPlugin(bb: BbPluginApi): Promise<void> {
  const settings = bb.settings.define({
    command: {
      type: "string",
      label: "Freehand executable",
      description:
        "Path or name of the freehand CLI. Use an absolute path if bb does not see your shell PATH.",
      default: "freehand",
    },
    provider: {
      type: "string",
      label: "Model provider",
      description:
        "Optional --provider override: openai-responses, openai-chat, anthropic or copilot. Empty uses Freehand's config.",
      default: "",
    },
    model: {
      type: "string",
      label: "Model",
      description: "Optional --model override. Empty uses Freehand's default.",
      default: "",
    },
    apiBase: {
      type: "string",
      label: "API base URL",
      description: "Optional --api-base override, for a gateway or local model.",
      default: "",
    },
    exposeClaudeConfig: {
      type: "boolean",
      label: "Use Claude config in Freehand sessions",
      description:
        "Copy ~/.claude/CLAUDE.md (with its @imports) to ~/.freehand/AGENTS.md and link ~/.claude/skills into ~/.freehand/skills on each host. Off removes only what this plugin added.",
      default: false,
    },
  });

  type Values = Awaited<ReturnType<typeof settings.get>>;
  const toOptions = (values: Values) => ({
    command: values.command.trim() || "freehand",
    provider: values.provider.trim(),
    model: values.model.trim(),
    apiBase: values.apiBase.trim(),
  });
  const commandOf = async () => toOptions(await settings.get()).command;

  const host = bb.hosts.experimental_client({ contract: freehandHostContract });
  const synced = new Set<string>();
  const syncHost = async (id: string, enabled: boolean) => {
    const report = await host.call("syncClaudeConfig", { enabled }, { hostId: id });
    synced.add(id);
    bb.log.info(
      `Claude config ${enabled ? "on" : "off"} for host ${id}: instructions ${report.instructions}, ${report.linkedSkills.length} skills linked, ${report.skippedSkills.length} skipped, ${report.removed.length} removed; MCP servers ${report.mcp.linked.length} added, ${report.mcp.skipped.length} skipped, ${report.mcp.removed.length} removed${report.mcp.error ? ` (${report.mcp.error})` : ""}`,
    );
    return report;
  };

  const syncAll = async (signal?: AbortSignal) => {
    const { exposeClaudeConfig } = await settings.get();
    for (const h of await bb.sdk.hosts.list()) {
      if (signal?.aborted) return;
      if (h.status !== "connected" || synced.has(h.id)) continue;
      await syncHost(h.id, exposeClaudeConfig).catch((error: unknown) =>
        bb.log.warn(`Could not sync Claude config on host ${h.id}: ${String(error)}`),
      );
    }
  };

  bb.rpc.register(rpcContract, {
    async listHosts() {
      const hosts = await bb.sdk.hosts.list();
      return {
        hosts: hosts.map((h) => ({ id: h.id, name: h.name, connected: h.status === "connected" })),
        exposeClaudeConfig: (await settings.get()).exposeClaudeConfig,
      };
    },
    async status({ hostId: id }) {
      return host.call("status", { command: await commandOf() }, { hostId: id });
    },
    async saveApiKey({ hostId: id, ...rest }) {
      return host.call("saveApiKey", { command: await commandOf(), ...rest }, { hostId: id });
    },
    async signOut({ hostId: id, provider }) {
      return host.call("signOut", { command: await commandOf(), provider }, { hostId: id });
    },
    async startChatgptSignIn({ hostId: id }) {
      return host.call("startChatgptSignIn", { command: await commandOf() }, { hostId: id });
    },
    async startCopilotSignIn({ hostId: id, makeDefault }) {
      return host.call("startCopilotSignIn", { command: await commandOf(), makeDefault }, { hostId: id });
    },
    async syncClaudeConfig({ hostId: id }) {
      return syncHost(id, (await settings.get()).exposeClaudeConfig);
    },
  });

  const initial = await settings.get();
  let registration = bb.providers.register(freehandProviderDeclaration(toOptions(initial)));
  settings.onChange((next, prev) => {
    registration.dispose();
    registration = bb.providers.register(freehandProviderDeclaration(toOptions(next)));
    if (next.exposeClaudeConfig !== prev.exposeClaudeConfig) {
      synced.clear();
      void syncAll().catch((error: unknown) => bb.log.warn(`Claude config sync failed: ${String(error)}`));
    }
  });

  // Apply the toggle to every connected host once, and again after it changes.
  bb.background.service("claude-config-sync", {
    async start(signal: AbortSignal): Promise<void> {
      while (!signal.aborted) {
        try {
          await syncAll(signal);
        } catch (error) {
          bb.log.warn(`Claude config sync pass failed: ${String(error)}`);
        }
        await new Promise<void>((done) => {
          const timer = setTimeout(done, HOST_POLL_INTERVAL_MS);
          signal.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
        });
      }
    },
  });
}
