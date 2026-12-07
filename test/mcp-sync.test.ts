import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { convertServer, syncMcpServers } from "../src/mcp-sync.js";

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
  const report = syncMcpServers(true, home, claudeJson);
  expect(report.linked).toEqual(["docs", "files", "plain"]);
  expect(report.skipped.map((s) => s.name)).toEqual(["mine", "oauth", "old"]);
  const c = config();
  expect(c.provider).toBe("anthropic");
  expect(c.mcp_servers.mine).toEqual({ command: "own" });
  expect(c.mcp_servers.files).toEqual({ command: "npx", args: ["-y", "files"], env: { TOKEN: "t" } });
  expect(statSync(join(home, "config.json")).mode & 0o077).toBe(0);
});

it("removes only its own unedited entries when turned off", () => {
  syncMcpServers(true, home, claudeJson);
  const c = config();
  c.mcp_servers.plain = { command: "edited" };
  writeFileSync(join(home, "config.json"), JSON.stringify(c));
  const report = syncMcpServers(false, home, claudeJson);
  expect(report.removed.sort()).toEqual(["mcp_servers.docs", "mcp_servers.files"]);
  expect(Object.keys(config().mcp_servers).sort()).toEqual(["mine", "plain"]);
});

it("does not touch a config.json it cannot parse", () => {
  writeFileSync(join(home, "config.json"), "{not json");
  const report = syncMcpServers(true, home, claudeJson);
  expect(report.error).toMatch(/not valid JSON/);
  expect(readFileSync(join(home, "config.json"), "utf8")).toBe("{not json");
});
