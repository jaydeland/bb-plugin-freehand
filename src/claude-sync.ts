import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { SyncReport } from "./contract.js";
import { syncMcpServers } from "./mcp-sync.js";

/** First line of the generated AGENTS.md; the sync only touches a file that starts with it. */
export const MARKER = "<!-- bb-plugin-freehand: generated from Claude config; edits are overwritten -->";
const MANIFEST = ".bb-claude-sync.json";
const MAX_INSTRUCTIONS_BYTES = 256 * 1024;
const MAX_IMPORT_DEPTH = 5;

export interface SyncPaths {
  readonly freehandHome: string;
  readonly claudeHome: string;
  /** Claude's user config, which holds its user-scope `mcpServers`. */
  readonly claudeJson: string;
}

export function defaultSyncPaths(env: NodeJS.ProcessEnv = process.env): SyncPaths {
  return {
    freehandHome: env.FREEHAND_HOME || join(homedir(), ".freehand"),
    claudeHome: env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"),
    claudeJson: env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, ".claude.json") : join(homedir(), ".claude.json"),
  };
}

interface Manifest {
  skills: string[];
}

function readManifest(freehandHome: string): Manifest {
  try {
    const parsed = JSON.parse(readFileSync(join(freehandHome, MANIFEST), "utf8")) as Partial<Manifest>;
    return { skills: Array.isArray(parsed.skills) ? parsed.skills.filter((s) => typeof s === "string") : [] };
  } catch {
    return { skills: [] };
  }
}

/** Inlines Claude's `@path` import lines, so Freehand (which does not expand them) sees the content. */
export function expandImports(file: string, depth = 0, seen = new Set<string>()): string {
  const absolute = resolve(file);
  if (seen.has(absolute)) return "";
  seen.add(absolute);
  let text: string;
  try {
    text = readFileSync(absolute, "utf8");
  } catch {
    return `<!-- could not read ${absolute} -->`;
  }
  if (depth >= MAX_IMPORT_DEPTH) return text;
  let inFence = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      const match = inFence ? null : /^\s*@(\S+)\s*$/.exec(line);
      if (!match) return line;
      const raw = match[1]!.replace(/^~(?=\/)/, homedir());
      const target = isAbsolute(raw) ? raw : resolve(dirname(absolute), raw);
      return existsSync(target) ? expandImports(target, depth + 1, seen).trimEnd() : line;
    })
    .join("\n");
}

function isOurInstructions(path: string): boolean {
  try {
    return readFileSync(path, "utf8").startsWith(MARKER);
  } catch {
    return false;
  }
}

function syncInstructions(paths: SyncPaths, enabled: boolean): SyncReport["instructions"] {
  const target = join(paths.freehandHome, "AGENTS.md");
  const source = join(paths.claudeHome, "CLAUDE.md");
  const exists = existsSync(target);
  if (exists && !isOurInstructions(target)) return enabled ? "conflict" : "none";
  if (!enabled || !existsSync(source)) {
    if (exists) {
      rmSync(target);
      return "removed";
    }
    return enabled ? "absent" : "none";
  }
  let body = expandImports(source);
  if (Buffer.byteLength(body) > MAX_INSTRUCTIONS_BYTES) {
    body = `${body.slice(0, MAX_INSTRUCTIONS_BYTES)}\n\n<!-- truncated -->`;
  }
  writeFileSync(target, `${MARKER}\n<!-- source: ${source} -->\n\n${body}\n`, { mode: 0o600 });
  return "written";
}

function isLinkInto(path: string, root: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink() && resolve(dirname(path), readlinkSync(path)).startsWith(resolve(root) + "/");
  } catch {
    return false;
  }
}

/**
 * Mirrors ~/.claude/CLAUDE.md into ~/.freehand/AGENTS.md and links each ~/.claude/skills/<name>
 * into ~/.freehand/skills/, and adds Claude's user MCP servers to Freehand's config.json. Turning it off removes only what an earlier sync created.
 */
export function syncClaudeConfig(enabled: boolean, paths: SyncPaths = defaultSyncPaths()): SyncReport {
  mkdirSync(paths.freehandHome, { recursive: true });
  const skillsDir = join(paths.freehandHome, "skills");
  const claudeSkills = join(paths.claudeHome, "skills");
  const manifest = readManifest(paths.freehandHome);
  const report: SyncReport = {
    enabled,
    freehandHome: paths.freehandHome,
    claudeHome: paths.claudeHome,
    instructions: syncInstructions(paths, enabled),
    linkedSkills: [],
    skippedSkills: [],
    removed: [],
    mcp: syncMcpServers(enabled, paths.freehandHome, paths.claudeJson),
  };

  const wanted = new Set<string>();
  if (enabled && existsSync(claudeSkills)) {
    for (const name of readdirSync(claudeSkills).sort()) {
      const source = join(claudeSkills, name);
      try {
        if (!statSync(source).isDirectory() || !existsSync(join(source, "SKILL.md"))) continue;
      } catch {
        continue;
      }
      const target = join(skillsDir, name);
      const present = lstatSync(target, { throwIfNoEntry: false }) !== undefined;
      if (present && !isLinkInto(target, paths.claudeHome)) {
        report.skippedSkills.push({ name, reason: "a Freehand skill with this name exists" });
        continue;
      }
      mkdirSync(skillsDir, { recursive: true });
      rmSync(target, { force: true }); // re-point a link from an earlier sync
      symlinkSync(source, target, "dir");
      wanted.add(name);
      report.linkedSkills.push(name);
    }
  }

  for (const name of manifest.skills) {
    const target = join(skillsDir, name);
    if (!wanted.has(name) && isLinkInto(target, paths.claudeHome)) {
      rmSync(target);
      report.removed.push(`skills/${name}`);
    }
  }
  if (report.instructions === "removed") report.removed.push("AGENTS.md");

  const manifestPath = join(paths.freehandHome, MANIFEST);
  if (wanted.size > 0) writeFileSync(manifestPath, JSON.stringify({ skills: [...wanted] }, null, 2));
  else rmSync(manifestPath, { force: true });
  return report;
}
