import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { SyncReport } from "./contract.js";
import { isLinkInto, linkDir, linkTarget, removeLink } from "./link.js";
import { claudeMcpSource, codexMcpSource, syncMcpServers, workspaceMcpNames, type McpSource } from "./mcp-sync.js";
import { SOURCE_IDS, SOURCE_LABELS, defaultSyncPaths, sourceHome, type SourceId, type SourceToggles, type SyncPaths } from "./sources.js";

export { defaultSyncPaths, type SyncPaths } from "./sources.js";

/** Every generated AGENTS.md starts with this; the sync only touches a file that does. */
const MARKER_PREFIX = "<!-- bb-plugin-freehand: generated from ";
export const markerFor = (id: SourceId) => `${MARKER_PREFIX}${SOURCE_LABELS[id]} config; edits are overwritten -->`;
/** Kept for callers of v0.1: the Claude marker did not change. */
export const MARKER = markerFor("claude");
const MANIFEST = ".bb-claude-sync.json";
const MAX_INSTRUCTIONS_BYTES = 256 * 1024;
const MAX_IMPORT_DEPTH = 5;

function readManifest(freehandHome: string): string[] {
  try {
    const parsed = JSON.parse(readFileSync(join(freehandHome, MANIFEST), "utf8")) as { skills?: unknown };
    return Array.isArray(parsed.skills) ? parsed.skills.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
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
      const raw = match[1]!.replace(/^~(?=[\\/])/, homedir());
      const target = isAbsolute(raw) ? raw : resolve(dirname(absolute), raw);
      return existsSync(target) ? expandImports(target, depth + 1, seen).trimEnd() : line;
    })
    .join("\n");
}

/** Codex reads AGENTS.override.md in place of AGENTS.md when both exist. */
function codexInstructions(codexHome: string): string {
  const override = join(codexHome, "AGENTS.override.md");
  return existsSync(override) ? override : join(codexHome, "AGENTS.md");
}

function instructionsFile(id: SourceId, paths: SyncPaths): string {
  return id === "claude" ? join(paths.claudeHome, "CLAUDE.md") : codexInstructions(paths.codexHome);
}

function isOurInstructions(path: string): boolean {
  try {
    return readFileSync(path, "utf8").startsWith(MARKER_PREFIX);
  } catch {
    return false;
  }
}

function writeIfChanged(path: string, text: string): void {
  if (existsSync(path) && readFileSync(path, "utf8") === text) return;
  writeFileSync(path, text, { mode: 0o600 });
}

/** Writes ~/.freehand/AGENTS.md from the first turned-on source that has instructions. */
function syncInstructions(paths: SyncPaths, on: readonly SourceId[]): Pick<SyncReport, "instructions" | "instructionsSource"> {
  const target = join(paths.freehandHome, "AGENTS.md");
  const exists = existsSync(target);
  if (exists && !isOurInstructions(target)) return { instructions: on.length > 0 ? "conflict" : "none", instructionsSource: null };
  const source = on.find((id) => existsSync(instructionsFile(id, paths)));
  if (!source) {
    if (exists) {
      rmSync(target);
      return { instructions: "removed", instructionsSource: null };
    }
    return { instructions: on.length > 0 ? "absent" : "none", instructionsSource: null };
  }
  const file = instructionsFile(source, paths);
  let body = source === "claude" ? expandImports(file) : readFileSync(file, "utf8");
  if (Buffer.byteLength(body) > MAX_INSTRUCTIONS_BYTES) {
    body = `${body.slice(0, MAX_INSTRUCTIONS_BYTES)}\n\n<!-- truncated -->`;
  }
  writeIfChanged(target, `${markerFor(source)}\n<!-- source: ${file} -->\n\n${body}\n`);
  return { instructions: "written", instructionsSource: source };
}

/** Skill folders of a source: a directory with a SKILL.md. Codex keeps its built-in skills in `.system`. */
function sourceSkills(id: SourceId, paths: SyncPaths): string[] {
  const dir = join(sourceHome(id, paths), "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .sort()
    .filter((name) => {
      try {
        return statSync(join(dir, name)).isDirectory() && existsSync(join(dir, name, "SKILL.md"));
      } catch {
        return false;
      }
    });
}

function projectDirs(file: string, key: string): string[] {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const projects = parsed[key];
    return projects && typeof projects === "object" && !Array.isArray(projects) ? Object.keys(projects) : [];
  } catch {
    return [];
  }
}

/** Folders whose `.mcp.json` bb may send to a Freehand session: those Freehand trusts and those Claude knows. */
function workspaceDirs(paths: SyncPaths): string[] {
  return [
    ...new Set([...projectDirs(join(paths.freehandHome, "config.json"), "projects"), ...projectDirs(paths.claudeJson, "projects")]),
  ];
}

function mcpSources(on: readonly SourceId[], paths: SyncPaths): McpSource[] {
  return on.map((id) => (id === "claude" ? claudeMcpSource(paths.claudeJson) : codexMcpSource(paths.codexHome)));
}

/**
 * Shares each turned-on agent config with Freehand: instructions into ~/.freehand/AGENTS.md, skill folders
 * linked into ~/.freehand/skills/, and user MCP servers added to Freehand's config.json. Claude wins a name
 * clash with Codex. Turning a source off removes only what an earlier sync created from it.
 */
export function syncAgentConfig(toggles: SourceToggles, paths: SyncPaths = defaultSyncPaths()): SyncReport {
  mkdirSync(paths.freehandHome, { recursive: true });
  const on = SOURCE_IDS.filter((id) => toggles[id]);
  const roots = SOURCE_IDS.map((id) => sourceHome(id, paths));
  const skillsDir = join(paths.freehandHome, "skills");
  const report: SyncReport = {
    ...toggles,
    freehandHome: paths.freehandHome,
    claudeHome: paths.claudeHome,
    codexHome: paths.codexHome,
    ...syncInstructions(paths, on),
    linkedSkills: [],
    skippedSkills: [],
    removed: [],
    mcp: syncMcpServers(mcpSources(on, paths), paths.freehandHome, workspaceMcpNames(workspaceDirs(paths))),
  };

  const wanted = new Set<string>();
  for (const id of on) {
    for (const name of sourceSkills(id, paths)) {
      if (wanted.has(name)) {
        report.skippedSkills.push({ name, source: id, reason: "the Claude skill with this name is linked" });
        continue;
      }
      const source = join(sourceHome(id, paths), "skills", name);
      const target = join(skillsDir, name);
      const present = lstatSync(target, { throwIfNoEntry: false }) !== undefined;
      if (present && !isLinkInto(target, roots)) {
        report.skippedSkills.push({ name, source: id, reason: "a Freehand skill with this name exists" });
        continue;
      }
      if (linkTarget(target) !== resolve(source)) {
        mkdirSync(skillsDir, { recursive: true });
        if (present) removeLink(target); // re-point a link from an earlier sync
        linkDir(source, target);
      }
      wanted.add(name);
      report.linkedSkills.push({ name, source: id });
    }
  }

  for (const name of readManifest(paths.freehandHome)) {
    const target = join(skillsDir, name);
    if (!wanted.has(name) && isLinkInto(target, roots)) {
      removeLink(target);
      report.removed.push(`skills/${name}`);
    }
  }
  if (report.instructions === "removed") report.removed.push("AGENTS.md");

  const manifestPath = join(paths.freehandHome, MANIFEST);
  if (wanted.size > 0) writeIfChanged(manifestPath, JSON.stringify({ skills: [...wanted] }, null, 2));
  else rmSync(manifestPath, { force: true });
  return report;
}

/** Folders to watch, each with the entry names that matter (null: any change in the folder). */
export type WatchTargets = Map<string, Set<string> | null>;

/** The files a sync reads for the turned-on sources, so a change to one can start a new sync. */
export function watchTargets(toggles: SourceToggles, paths: SyncPaths = defaultSyncPaths()): WatchTargets {
  const targets: WatchTargets = new Map();
  const add = (file: string) => {
    const dir = dirname(resolve(file));
    const names = targets.get(dir);
    if (names === null) return;
    targets.set(dir, (names ?? new Set<string>()).add(basename(file)));
  };
  const addDir = (dir: string) => targets.set(resolve(dir), null);
  if (toggles.claude) {
    const seen = new Set<string>();
    expandImports(join(paths.claudeHome, "CLAUDE.md"), 0, seen);
    add(join(paths.claudeHome, "CLAUDE.md"));
    for (const file of seen) add(file);
    add(paths.claudeJson);
    add(join(paths.claudeHome, "skills"));
    addDir(join(paths.claudeHome, "skills"));
  }
  if (toggles.codex) {
    for (const name of ["AGENTS.md", "AGENTS.override.md", "config.toml", "skills"]) add(join(paths.codexHome, name));
    addDir(join(paths.codexHome, "skills"));
  }
  return targets;
}
