import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MARKER, syncClaudeConfig, type SyncPaths } from "../src/claude-sync.js";

let root: string;
let paths: SyncPaths;

function skill(home: string, name: string) {
  mkdirSync(join(home, "skills", name), { recursive: true });
  writeFileSync(join(home, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: x\n---\n`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "freehand-sync-"));
  paths = { freehandHome: join(root, "freehand"), claudeHome: join(root, "claude"), claudeJson: join(root, "claude.json") };
  mkdirSync(paths.claudeHome, { recursive: true });
  writeFileSync(join(paths.claudeHome, "CLAUDE.md"), "# Mine\n@rules/a.md\n```\n@not-an-import\n```\n");
  mkdirSync(join(paths.claudeHome, "rules"));
  writeFileSync(join(paths.claudeHome, "rules", "a.md"), "Rule A\n@b.md\n");
  writeFileSync(join(paths.claudeHome, "rules", "b.md"), "Rule B\n");
  skill(paths.claudeHome, "deploy");
  skill(paths.claudeHome, "review");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

it("writes instructions with imports inlined and links skills", () => {
  const report = syncClaudeConfig(true, paths);
  const agents = readFileSync(join(paths.freehandHome, "AGENTS.md"), "utf8");
  expect(agents.startsWith(MARKER)).toBe(true);
  expect(agents).toContain("Rule A\nRule B");
  expect(agents).toContain("@not-an-import"); // fenced lines stay as they are
  expect(report.linkedSkills).toEqual(["deploy", "review"]);
  expect(lstatSync(join(paths.freehandHome, "skills", "deploy")).isSymbolicLink()).toBe(true);
});

it("does not touch the user's own AGENTS.md or skills", () => {
  mkdirSync(paths.freehandHome, { recursive: true });
  writeFileSync(join(paths.freehandHome, "AGENTS.md"), "my own rules\n");
  skill(paths.freehandHome, "deploy");
  const report = syncClaudeConfig(true, paths);
  expect(report.instructions).toBe("conflict");
  expect(readFileSync(join(paths.freehandHome, "AGENTS.md"), "utf8")).toBe("my own rules\n");
  expect(report.skippedSkills.map((s) => s.name)).toEqual(["deploy"]);
  expect(report.linkedSkills).toEqual(["review"]);

  const off = syncClaudeConfig(false, paths);
  expect(off.removed).toEqual(["skills/review"]);
  expect(existsSync(join(paths.freehandHome, "skills", "deploy", "SKILL.md"))).toBe(true);
  expect(existsSync(join(paths.freehandHome, "AGENTS.md"))).toBe(true);
});

it("removes only what it added when turned off", () => {
  syncClaudeConfig(true, paths);
  const report = syncClaudeConfig(false, paths);
  expect(report.instructions).toBe("removed");
  expect(report.removed.sort()).toEqual(["AGENTS.md", "skills/deploy", "skills/review"]);
  expect(existsSync(join(paths.claudeHome, "skills", "deploy", "SKILL.md"))).toBe(true);
});

it("drops links to skills that left ~/.claude", () => {
  syncClaudeConfig(true, paths);
  rmSync(join(paths.claudeHome, "skills", "review"), { recursive: true });
  const report = syncClaudeConfig(true, paths);
  expect(report.linkedSkills).toEqual(["deploy"]);
  expect(report.removed).toEqual(["skills/review"]);
});
