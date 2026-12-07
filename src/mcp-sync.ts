import { chmodSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Records each server the sync wrote, so it changes or removes only its own entries. */
const MANIFEST = ".bb-claude-mcp.json";

type Spec = Record<string, unknown>;

export interface McpSyncReport {
  linked: string[];
  skipped: { name: string; reason: string }[];
  removed: string[];
  error?: string;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringMap(value: unknown): Record<string, string> | undefined {
  if (!isObject(value)) return undefined;
  const out = Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Turns one Claude `mcpServers` entry into Freehand's `mcp_servers` shape, or says why it cannot. */
export function convertServer(raw: unknown): { spec: Spec } | { reason: string } {
  if (!isObject(raw)) return { reason: "not an object" };
  const type = typeof raw.type === "string" ? raw.type : raw.command ? "stdio" : raw.url ? "http" : "";
  if (type === "stdio" && typeof raw.command === "string" && raw.command) {
    const spec: Spec = { command: raw.command };
    if (Array.isArray(raw.args)) spec.args = raw.args.filter((a) => typeof a === "string");
    const env = stringMap(raw.env);
    if (env) spec.env = env;
    if (typeof raw.cwd === "string" && raw.cwd) spec.cwd = raw.cwd;
    return { spec };
  }
  if (type === "http" && typeof raw.url === "string" && raw.url) {
    const headers = stringMap(raw.headers);
    // Claude signs in to a header-less HTTP server with OAuth. Freehand has no OAuth client, so it would get 401s.
    if (!headers) return { reason: "needs an OAuth sign-in, which Freehand does not support" };
    return { spec: { url: raw.url, headers } };
  }
  if (type === "sse") return { reason: "uses the SSE transport, which Freehand does not support" };
  return { reason: `unsupported server type "${type || "unknown"}"` };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Claude keeps user-scope servers in ~/.claude.json, or in $CLAUDE_CONFIG_DIR/.claude.json when that is set. */
export function claudeUserServers(claudeJson: string): Record<string, unknown> {
  if (!existsSync(claudeJson)) return {};
  const parsed = readJson(claudeJson);
  return isObject(parsed) && isObject(parsed.mcpServers) ? parsed.mcpServers : {};
}

/**
 * Adds Claude's user MCP servers to `mcp_servers` in Freehand's config.json. A server that the person
 * already set in Freehand is never changed. Turning it off removes only entries this sync wrote and nobody edited.
 */
export function syncMcpServers(enabled: boolean, freehandHome: string, claudeJson: string): McpSyncReport {
  const report: McpSyncReport = { linked: [], skipped: [], removed: [] };
  const configPath = join(freehandHome, "config.json");
  const manifestPath = join(freehandHome, MANIFEST);

  let manifest: Record<string, Spec> = {};
  try {
    const parsed = readJson(manifestPath);
    if (isObject(parsed) && isObject(parsed.servers)) manifest = parsed.servers as Record<string, Spec>;
  } catch {
    /* no earlier sync */
  }

  let config: Record<string, unknown> = {};
  if (existsSync(configPath)) {
    try {
      const parsed = readJson(configPath);
      if (!isObject(parsed)) throw new Error("not an object");
      config = parsed;
    } catch (error) {
      report.error = `Freehand config.json is not valid JSON, so MCP servers were not changed (${String(error)})`;
      return report;
    }
  }
  if (!enabled && Object.keys(manifest).length === 0) return report;

  let claude: Record<string, unknown> = {};
  if (enabled) {
    try {
      claude = claudeUserServers(claudeJson);
    } catch (error) {
      report.error = `Could not read ${claudeJson} (${String(error)})`;
      return report;
    }
  }

  const servers: Record<string, unknown> = isObject(config.mcp_servers) ? { ...config.mcp_servers } : {};
  const ours = (name: string) => name in manifest && same(servers[name], manifest[name]);
  const written: Record<string, Spec> = {};

  for (const name of Object.keys(claude).sort()) {
    const converted = convertServer(claude[name]);
    if ("reason" in converted) {
      report.skipped.push({ name, reason: converted.reason });
      continue;
    }
    if (name in servers && !ours(name) && !same(servers[name], converted.spec)) {
      report.skipped.push({ name, reason: "a Freehand MCP server with this name exists" });
      continue;
    }
    if (name in servers && !ours(name)) continue; // the person set the same server by hand: leave it theirs
    servers[name] = converted.spec;
    written[name] = converted.spec;
    report.linked.push(name);
  }

  for (const name of Object.keys(manifest)) {
    if (!(name in written) && ours(name)) {
      delete servers[name];
      report.removed.push(`mcp_servers.${name}`);
    }
  }

  const changed = !same(servers, isObject(config.mcp_servers) ? config.mcp_servers : {});
  if (changed) {
    const next = { ...config };
    if (Object.keys(servers).length > 0) next.mcp_servers = servers;
    else delete next.mcp_servers;
    const temp = `${configPath}.bb-${process.pid}`;
    const mode = existsSync(configPath) ? statSync(configPath).mode & 0o777 : 0o600;
    writeFileSync(temp, `${JSON.stringify(next, null, 1)}\n`, { mode });
    // Copied env and headers can hold tokens: keep the file private to the user.
    const secret = Object.values(written).some((s) => s.env || s.headers);
    if (secret) chmodSync(temp, mode & 0o700);
    renameSync(temp, configPath);
  }

  if (Object.keys(written).length > 0) {
    writeFileSync(manifestPath, JSON.stringify({ servers: written }, null, 2), { mode: 0o600 });
  } else {
    rmSync(manifestPath, { force: true });
  }
  return report;
}
