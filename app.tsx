// Settings section: sign Freehand in on a host and sync the Claude and Codex config toggles.
import { useCallback, useEffect, useState } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server";
import type { SyncReport } from "./src/contract";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

type Host = { id: string; name: string; connected: boolean };
type KeyProvider = "anthropic" | "openai";

function Output({ text }: { text: string }) {
  return (
    <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 text-xs">
      {text}
    </pre>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-lg border border-border p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const LABEL = { claude: "Claude", codex: "Codex" } as const;
const onOff = (on: boolean) => (on ? "on" : "off");
const listOf = (items: { name: string; source: keyof typeof LABEL }[]) =>
  items.map((item) => `${item.name} (${LABEL[item.source]})`).join(", ");

function describeSync(report: SyncReport): string {
  const source = report.instructionsSource ? ` from ${LABEL[report.instructionsSource]}` : "";
  const lines = [
    `Claude config is ${onOff(report.claude)}. Codex config is ${onOff(report.codex)}.`,
    `Instructions (${report.freehandHome}/AGENTS.md): ${report.instructions}${source}`,
  ];
  if (report.instructions === "conflict") {
    lines.push("  AGENTS.md exists and was not made by this plugin, so it was not changed.");
  }
  if (report.linkedSkills.length > 0) lines.push(`Linked skills: ${listOf(report.linkedSkills)}`);
  for (const skipped of report.skippedSkills) {
    lines.push(`Skipped ${LABEL[skipped.source]} skill ${skipped.name}: ${skipped.reason}`);
  }
  if (report.mcp.linked.length > 0) lines.push(`Added MCP servers: ${listOf(report.mcp.linked)}`);
  for (const skipped of report.mcp.skipped) {
    lines.push(`Skipped ${LABEL[skipped.source]} MCP server ${skipped.name}: ${skipped.reason}`);
  }
  if (report.mcp.error) lines.push(`MCP servers: ${report.mcp.error}`);
  const removed = [...report.removed, ...report.mcp.removed];
  if (removed.length > 0) lines.push(`Removed: ${removed.join(", ")}`);
  return lines.join("\n");
}

function FreehandAuthSection() {
  const rpc = useRpc<typeof rpcContract>();
  const [hosts, setHosts] = useState<Host[]>([]);
  const [hostId, setHostId] = useState<string | null>(null);
  const [toggles, setToggles] = useState({ claude: false, codex: false });
  const [status, setStatus] = useState<string>("");
  const [message, setMessage] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [signInUrl, setSignInUrl] = useState<string | null>(null);
  const [copilot, setCopilot] = useState<{ url: string; code: string } | null>(null);
  const [copilotDefault, setCopilotDefault] = useState(false);
  const [provider, setProvider] = useState<KeyProvider>("anthropic");
  const [key, setKey] = useState("");
  const [makeDefault, setMakeDefault] = useState(true);
  const [syncText, setSyncText] = useState("");

  useEffect(() => {
    rpc.call("listHosts").then(
      (result) => {
        setHosts(result.hosts);
        setToggles({ claude: result.exposeClaudeConfig, codex: result.exposeCodexConfig });
        setHostId((current) => current ?? result.hosts.find((h) => h.connected)?.id ?? null);
      },
      (error: unknown) => setMessage(String(error)),
    );
  }, [rpc]);

  const refresh = useCallback(async () => {
    if (hostId === null) return;
    const result = await rpc.call("status", { hostId });
    setStatus(result.output || (result.ok ? "No output." : "freehand status failed."));
  }, [hostId, rpc]);

  useEffect(() => {
    void refresh().catch((error: unknown) => setStatus(String(error)));
  }, [refresh]);

  const run = async (action: () => Promise<string | void>) => {
    setBusy(true);
    setMessage("");
    try {
      const text = await action();
      if (text) setMessage(text);
      await refresh();
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };

  if (hosts.length === 0) {
    return <p className="text-sm text-muted-foreground">No hosts are enrolled.</p>;
  }
  const disabled = busy || hostId === null;

  return (
    <div className="space-y-4">
      {hosts.length > 1 ? (
        <label className="flex items-center gap-2 text-sm">
          Host
          <select
            className="rounded-md border border-input bg-transparent px-2 py-1"
            value={hostId ?? ""}
            onChange={(event) => setHostId(event.target.value)}
          >
            {hosts.map((h) => (
              <option key={h.id} value={h.id} disabled={!h.connected}>
                {h.name}
                {h.connected ? "" : " (disconnected)"}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <Group title="Sign-in status">
        <Output text={status || "Loading…"} />
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => void run(async () => {})}>
          Refresh
        </Button>
      </Group>

      <Group title="Sign in with ChatGPT">
        <p className="text-xs text-muted-foreground">
          Uses your ChatGPT Plus or Pro plan. The sign-in page returns to 127.0.0.1 on the host, so open the link in a
          browser on that machine.
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={disabled}
            onClick={() =>
              void run(async () => {
                const result = await rpc.call("startChatgptSignIn", { hostId: hostId! });
                setSignInUrl(result.url);
                if (result.url) window.open(result.url, "_blank", "noopener");
                return result.url ? "Finish the sign-in in the browser, then select Refresh." : result.output;
              })
            }
          >
            Sign in with ChatGPT
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() =>
              void run(async () => (await rpc.call("signOut", { hostId: hostId!, provider: "chatgpt" })).output)
            }
          >
            Sign out of ChatGPT
          </Button>
        </div>
        {signInUrl ? (
          <a className="block break-all text-xs underline" href={signInUrl} target="_blank" rel="noopener noreferrer">
            Open the sign-in page
          </a>
        ) : null}
      </Group>

      <Group title="Sign in with GitHub Copilot">
        <p className="text-xs text-muted-foreground">
          Uses your Copilot subscription. GitHub shows a page and a one-time code, and you can enter the code in any
          browser. The host needs Freehand with Copilot support: uv tool install --python 3.12 "freehand-ai[copilot]".
        </p>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={copilotDefault} onCheckedChange={(checked) => setCopilotDefault(checked === true)} />
          Use Copilot for new sessions
        </label>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={disabled}
            onClick={() =>
              void run(async () => {
                setCopilot(null);
                const result = await rpc.call("startCopilotSignIn", { hostId: hostId!, makeDefault: copilotDefault });
                if (!result.url || !result.code) return result.output || "Copilot sign-in did not start.";
                setCopilot({ url: result.url, code: result.code });
                window.open(result.url, "_blank", "noopener");
                return "Enter the code on the GitHub page, then select Refresh.";
              })
            }
          >
            Sign in with Copilot
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() =>
              void run(async () => (await rpc.call("signOut", { hostId: hostId!, provider: "copilot" })).output)
            }
          >
            Sign out of Copilot
          </Button>
        </div>
        {copilot ? (
          <div className="space-y-1 text-xs">
            <div>
              Code: <code className="rounded bg-muted px-1 py-0.5 text-sm font-semibold">{copilot.code}</code>{" "}
              <button type="button" className="underline" onClick={() => void navigator.clipboard?.writeText(copilot.code)}>
                Copy
              </button>
            </div>
            <a className="block break-all underline" href={copilot.url} target="_blank" rel="noopener noreferrer">
              {copilot.url}
            </a>
          </div>
        ) : null}
      </Group>

      <Group title="API key">
        <p className="text-xs text-muted-foreground">
          bb sends the key to Freehand on the host, which saves it in ~/.freehand/auth.json. bb does not keep a copy.
        </p>
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const value = key.trim();
            void run(async () => {
              const result = await rpc.call("saveApiKey", { hostId: hostId!, provider, key: value, makeDefault });
              if (result.ok) setKey("");
              return result.output || (result.ok ? "Saved." : "Could not save the key.");
            });
          }}
        >
          <div className="flex gap-2">
            <select
              className="rounded-md border border-input bg-transparent px-2 py-1 text-sm"
              value={provider}
              onChange={(event) => setProvider(event.target.value as KeyProvider)}
            >
              <option value="anthropic">Anthropic</option>
              <option value="openai">OpenAI</option>
            </select>
            <Input
              type="password"
              placeholder={provider === "anthropic" ? "sk-ant-…" : "sk-…"}
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={makeDefault} onCheckedChange={(checked) => setMakeDefault(checked === true)} />
            Use this provider for new sessions
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={disabled || key.trim().length < 8}>
              Save key
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() =>
                void run(async () => (await rpc.call("signOut", { hostId: hostId!, provider })).output)
              }
            >
              Remove saved key
            </Button>
          </div>
        </form>
      </Group>

      <Group title="Claude and Codex config">
        <p className="text-xs text-muted-foreground">
          Turn these on or off with “Use Claude config in Freehand sessions” and “Use Codex config in Freehand
          sessions” above. Claude config is {onOff(toggles.claude)}, Codex config is {onOff(toggles.codex)}. The
          host syncs again when ~/.claude, ~/.claude.json or ~/.codex change.
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() =>
            void run(async () => {
              const report = await rpc.call("syncAgentConfig", { hostId: hostId! });
              setToggles({ claude: report.claude, codex: report.codex });
              setSyncText(describeSync(report));
            })
          }
        >
          Sync now
        </Button>
        {syncText ? <Output text={syncText} /> : null}
      </Group>

      {message ? <Output text={message} /> : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "freehand-auth",
    title: "Freehand sign-in",
    description: "Sign Freehand in on a host, and share your Claude or Codex config with it.",
    component: FreehandAuthSection,
  });
});
