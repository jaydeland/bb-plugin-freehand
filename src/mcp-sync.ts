import { chmodSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseToml } from "smol-toml";
import { SOURCE_LABELS, type SourceId } from "./sources.js";

/** Records each server the sync wrote, so it changes or removes only its own entries. */
const MANIFEST = ".bb-claude-mcp.json";

type Spec = Record<string, unknown>;
export type Converted = { spec: Spec } | { reason: string };

export interface McpSyncReport {
  linked: { name: string; source: SourceId }[];
  skipped: { name: string; source: SourceId; reason: string }[];
  removed: string[];
  error?: string;
}

/** One source of user MCP servers: how to read its raw entries and turn each into Freehand's shape. */
export interface McpSource {
  readonly id: SourceId;
  read(): Record<string, unknown>;
  convert(raw: unknown): Converted;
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

function stdioSpec(raw: Record<string, unknown>): Spec {
  const spec: Spec = { command: raw.command };
  if (Array.isArray(raw.args)) spec.args = raw.args.filter((a) => typeof a === "string");
  const env = stringMap(raw.env);
  if (env) spec.env = env;
  if (typeof raw.cwd === "string" && raw.cwd) spec.cwd = raw.cwd;
  return spec;
}

const OAUTH_REASON = "needs an OAuth sign-in, which Freehand does not support";

/** Turns one Claude `mcpServers` entry into Freehand's `mcp_servers` shape, or says why it cannot. */
export function convertServer(raw: unknown): Converted {
  if (!isObject(raw)) return { reason: "not an object" };
  const type = typeof raw.type === "string" ? raw.type : raw.command ? "stdio" : raw.url ? "http" : "";
  if (type === "stdio" && typeof raw.command === "string" && raw.command) return { spec: stdioSpec(raw) };
  if (type === "http" && typeof raw.url === "string" && raw.url) {
    const headers = stringMap(raw.headers);
    // Claude signs in to a header-less HTTP server with OAuth. Freehand has no OAuth client, so it would get 401s.
    if (!headers) return { reason: OAUTH_REASON };
    return { spec: { url: raw.url, headers } };
  }
  if (type === "sse") return { reason: "uses the SSE transport, which Freehand does not support" };
  return { reason: `unsupported server type "${type || "unknown"}"` };
}

/**
 * Turns one Codex `[mcp_servers.<name>]` table into Freehand's shape. Token settings become `${NAME}`
 * header templates, which Freehand fills from the environment, so no secret is copied.
 */
export function convertCodexServer(raw: unknown): Converted {
  if (!isObject(raw)) return { reason: "not a table" };
  if (raw.enabled === false) return { reason: "is turned off in Codex" };
  if (typeof raw.command === "string" && raw.command) return { spec: stdioSpec(raw) };
  if (typeof raw.url === "string" && raw.url) {
    const headers: Record<string, string> = { ...stringMap(raw.http_headers) };
    for (const [header, variable] of Object.entries(stringMap(raw.env_http_headers) ?? {})) {
      headers[header] = `\${${variable}}`;
    }
    if (typeof raw.bearer_token_env_var === "string" && raw.bearer_token_env_var) {
      headers.Authorization = `Bearer \${${raw.bearer_token_env_var}}`;
    }
    if (Object.keys(headers).length === 0) return { reason: OAUTH_REASON };
    return { spec: { url: raw.url, headers } };
  }
  return { reason: "has neither command nor url" };
}

/** Claude keeps user-scope servers in ~/.claude.json, or in $CLAUDE_CONFIG_DIR/.claude.json when that is set. */
export function claudeUserServers(claudeJson: string): Record<string, unknown> {
  if (!existsSync(claudeJson)) return {};
  const parsed = readJson(claudeJson);
  return isObject(parsed) && isObject(parsed.mcpServers) ? parsed.mcpServers : {};
}

/** Codex keeps user servers under `[mcp_servers]` in $CODEX_HOME/config.toml. */
export function codexUserServers(configToml: string): Record<string, unknown> {
  if (!existsSync(configToml)) return {};
  const parsed = parseToml(readFileSync(configToml, "utf8")) as unknown;
  return isObject(parsed) && isObject(parsed.mcp_servers) ? parsed.mcp_servers : {};
}

export const claudeMcpSource = (claudeJson: string): McpSource => ({
  id: "claude",
  read: () => claudeUserServers(claudeJson),
  convert: convertServer,
});

export const codexMcpSource = (codexHome: string): McpSource => ({
  id: "codex",
  read: () => codexUserServers(join(codexHome, "config.toml")),
  convert: convertCodexServer,
});

/**
 * Names of the servers in each workspace `.mcp.json`, with the folder that has each one. bb's ACP bridge
 * sends these servers in `session/new`, and Freehand refuses a session whose server names clash with its
 * own config, so the sync must not copy them.
 */
export function workspaceMcpNames(dirs: Iterable<string>): Map<string, string> {
  const found = new Map<string, string>();
  for (const dir of dirs) {
    const file = join(dir, ".mcp.json");
    if (!existsSync(file)) continue;
    try {
      const parsed = readJson(file);
      if (!isObject(parsed) || !isObject(parsed.mcpServers)) continue;
      for (const name of Object.keys(parsed.mcpServers)) if (!found.has(name)) found.set(name, dir);
    } catch {
      /* bb skips a .mcp.json it cannot parse, so it sends nothing that could clash */
    }
  }
  return found;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Adds the user MCP servers of each source to `mcp_servers` in Freehand's config.json. Sources come in
 * priority order, so the first one wins a name clash. A server that the person set in Freehand is never
 * changed. An entry this sync wrote that is no longer wanted, and that nobody edited, is removed.
 */
export function syncMcpServers(
  sources: readonly McpSource[],
  freehandHome: string,
  workspaceNames: ReadonlyMap<string, string> = new Map(),
): McpSyncReport {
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
  if (sources.length === 0 && Object.keys(manifest).length === 0) return report;

  // Read every source first: a source that fails must not make the sync drop the servers it added before.
  const raw: { source: McpSource; servers: Record<string, unknown> }[] = [];
  for (const source of sources) {
    try {
      raw.push({ source, servers: source.read() });
    } catch (error) {
      report.error = `Could not read the ${SOURCE_LABELS[source.id]} MCP servers, so MCP servers were not changed (${String(error)})`;
      return report;
    }
  }

  const servers: Record<string, unknown> = isObject(config.mcp_servers) ? { ...config.mcp_servers } : {};
  const ours = (name: string) => name in manifest && same(servers[name], manifest[name]);
  const written: Record<string, Spec> = {};
  const writtenBy: Record<string, SourceId> = {};

  for (const { source, servers: entries } of raw) {
    for (const name of Object.keys(entries).sort()) {
      const converted = source.convert(entries[name]);
      if ("reason" in converted) {
        report.skipped.push({ name, source: source.id, reason: converted.reason });
        continue;
      }
      const workspace = workspaceNames.get(name);
      if (workspace) {
        report.skipped.push({ name, source: source.id, reason: `${workspace}/.mcp.json has a server with this name, which bb sends to the session` });
        continue;
      }
      if (name in written) {
        report.skipped.push({ name, source: source.id, reason: `the ${SOURCE_LABELS[writtenBy[name]!]} server with this name is used` });
        continue;
      }
      if (name in servers && !ours(name) && !same(servers[name], converted.spec)) {
        report.skipped.push({ name, source: source.id, reason: "a Freehand MCP server with this name exists" });
        continue;
      }
      if (name in servers && !ours(name)) continue; // the person set the same server by hand: leave it theirs
      servers[name] = converted.spec;
      written[name] = converted.spec;
      writtenBy[name] = source.id;
      report.linked.push({ name, source: source.id });
    }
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

  const nextManifest = JSON.stringify({ servers: written }, null, 2);
  if (Object.keys(written).length === 0) rmSync(manifestPath, { force: true });
  else if (!existsSync(manifestPath) || readFileSync(manifestPath, "utf8") !== nextManifest) {
    writeFileSync(manifestPath, nextManifest, { mode: 0o600 });
  }
  return report;
}
