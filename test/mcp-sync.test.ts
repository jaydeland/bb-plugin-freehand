import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { claudeMcpSource, codexMcpSource, convertCodexServer, convertServer, syncMcpServers, workspaceMcpNames } from "../src/mcp-sync.js";

const names = (items: { name: string }[]) => items.map((i) => i.name);

let root: string;
let home: string;
let claudeJson: string;
const config = () => JSON.parse(readFileSync(join(home, "config.json"), "utf8"));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "freehand-mcp-"));
  home = join(root, "freehand");
  mkdirSync(home);
  claudeJson = join(root, "claude.json");
  writeFileSync(
    claudeJson,
    JSON.stringify({
      mcpServers: {
        files: { type: "stdio", command: "npx", args: ["-y", "files"], env: { TOKEN: "t" } },
        plain: { command: "srv" },
        docs: { type: "http", url: "https://example.com/mcp", headers: { Authorization: "Bearer ${T}" } },
        oauth: { type: "http", url: "https://oauth.example.com/mcp" },
        old: { type: "sse", url: "https://sse.example.com" },
        mine: { command: "theirs" },
      },
    }),
  );
  writeFileSync(
    join(home, "config.json"),
    JSON.stringify({ provider: "anthropic", mcp_servers: { mine: { command: "own" } } }),
    { mode: 0o644 },
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

it("converts Claude server shapes", () => {
  expect(convertServer({ type: "stdio", command: "x", args: ["a", 1] })).toEqual({ spec: { command: "x", args: ["a"] } });
  expect(convertServer({ type: "http", url: "https://a" })).toHaveProperty("reason");
  expect(convertServer({ type: "sse", url: "https://a" })).toHaveProperty("reason");
});

it("adds supported servers, keeps the person's own, and keeps other settings", () => {
  const report = syncMcpServers([claudeMcpSource(claudeJson)], home);
  expect(names(report.linked)).toEqual(["docs", "files", "plain"]);
  expect(names(report.skipped)).toEqual(["mine", "oauth", "old"]);
  const c = config();
  expect(c.provider).toBe("anthropic");
  expect(c.mcp_servers.mine).toEqual({ command: "own" });
  expect(c.mcp_servers.files).toEqual({ command: "npx", args: ["-y", "files"], env: { TOKEN: "t" } });
  expect(statSync(join(home, "config.json")).mode & 0o077).toBe(0);
});

it("removes only its own unedited entries when turned off", () => {
  syncMcpServers([claudeMcpSource(claudeJson)], home);
  const c = config();
  c.mcp_servers.plain = { command: "edited" };
  writeFileSync(join(home, "config.json"), JSON.stringify(c));
  const report = syncMcpServers([], home);
  expect(report.removed.sort()).toEqual(["mcp_servers.docs", "mcp_servers.files"]);
  expect(Object.keys(config().mcp_servers).sort()).toEqual(["mine", "plain"]);
});

it("does not touch a config.json it cannot parse", () => {
  writeFileSync(join(home, "config.json"), "{not json");
  const report = syncMcpServers([claudeMcpSource(claudeJson)], home);
  expect(report.error).toMatch(/not valid JSON/);
  expect(readFileSync(join(home, "config.json"), "utf8")).toBe("{not json");
});

const CODEX_TOML = `
[mcp_servers.files]
command = "codex-files"

[mcp_servers.search]
command = "npx"
args = ["-y", "search"]
env = { KEY = "k" }

[mcp_servers.api]
url = "https://api.example.com/mcp"
bearer_token_env_var = "API_TOKEN"
env_http_headers = { "X-Team" = "TEAM_ID" }
http_headers = { "X-Client" = "freehand" }

[mcp_servers.login]
url = "https://login.example.com/mcp"

[mcp_servers.paused]
command = "paused"
enabled = false
`;

function codexHome(toml = CODEX_TOML) {
  const dir = join(root, "codex");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "config.toml"), toml);
  return dir;
}

it("converts Codex server shapes into env templates, not secrets", () => {
  expect(convertCodexServer({ command: "x", args: ["a"], env: { A: "1" }, cwd: "/w" })).toEqual({
    spec: { command: "x", args: ["a"], env: { A: "1" }, cwd: "/w" },
  });
  expect(
    convertCodexServer({ url: "https://a", bearer_token_env_var: "TOKEN", env_http_headers: { "X-A": "A_VAR" } }),
  ).toEqual({ spec: { url: "https://a", headers: { "X-A": "${A_VAR}", Authorization: "Bearer ${TOKEN}" } } });
  expect(convertCodexServer({ url: "https://a" })).toHaveProperty("reason");
  expect(convertCodexServer({ command: "x", enabled: false })).toEqual({ reason: "is turned off in Codex" });
});

it("adds Codex servers from config.toml", () => {
  const report = syncMcpServers([codexMcpSource(codexHome())], home);
  expect(report.linked).toEqual([
    { name: "api", source: "codex" },
    { name: "files", source: "codex" },
    { name: "search", source: "codex" },
  ]);
  expect(names(report.skipped)).toEqual(["login", "paused"]);
  expect(config().mcp_servers.api.headers).toEqual({
    "X-Client": "freehand",
    "X-Team": "${TEAM_ID}",
    Authorization: "Bearer ${API_TOKEN}",
  });
});

it("lets the first source win a name clash", () => {
  const report = syncMcpServers([claudeMcpSource(claudeJson), codexMcpSource(codexHome())], home);
  expect(config().mcp_servers.files).toEqual({ command: "npx", args: ["-y", "files"], env: { TOKEN: "t" } });
  expect(report.skipped).toContainEqual({ name: "files", source: "codex", reason: "the Claude server with this name is used" });
  expect(report.linked).toContainEqual({ name: "search", source: "codex" });
});

it("keeps earlier servers when a source cannot be read", () => {
  const codex = codexHome();
  syncMcpServers([codexMcpSource(codex)], home);
  writeFileSync(join(codex, "config.toml"), "[mcp_servers.broken\n");
  const report = syncMcpServers([codexMcpSource(codex)], home);
  expect(report.error).toMatch(/Codex MCP servers/);
  expect(Object.keys(config().mcp_servers).sort()).toEqual(["api", "files", "mine", "search"]);
});

it("skips servers that a workspace .mcp.json also has, and removes copies it added before", () => {
  syncMcpServers([claudeMcpSource(claudeJson)], home);
  expect(config().mcp_servers).toHaveProperty("files");

  const ws = join(root, "ws");
  mkdirSync(ws);
  writeFileSync(join(ws, ".mcp.json"), JSON.stringify({ mcpServers: { files: { command: "x" } } }));
  writeFileSync(join(root, "broken"), "");
  mkdirSync(join(root, "bad"));
  writeFileSync(join(root, "bad", ".mcp.json"), "{not json");

  const report = syncMcpServers([claudeMcpSource(claudeJson)], home, workspaceMcpNames([ws, join(root, "bad"), join(root, "none")]));
  expect(names(report.linked)).toEqual(["docs", "plain"]);
  expect(report.skipped.find((s) => s.name === "files")?.reason).toContain(".mcp.json");
  expect(report.removed).toEqual(["mcp_servers.files"]);
  expect(config().mcp_servers).not.toHaveProperty("files");
});
