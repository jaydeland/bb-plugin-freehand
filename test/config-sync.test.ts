import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MARKER, markerFor, syncAgentConfig, watchTargets, type SyncPaths } from "../src/config-sync.js";

const CLAUDE = { claude: true, codex: false };
const CODEX = { claude: false, codex: true };
const BOTH = { claude: true, codex: true };
const OFF = { claude: false, codex: false };
const names = (items: { name: string }[]) => items.map((i) => i.name);

let root: string;
let paths: SyncPaths;

function skill(home: string, name: string) {
  mkdirSync(join(home, "skills", name), { recursive: true });
  writeFileSync(join(home, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: x\n---\n`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "freehand-sync-"));
  paths = {
    freehandHome: join(root, "freehand"),
    claudeHome: join(root, "claude"),
    claudeJson: join(root, "claude.json"),
    codexHome: join(root, "codex"),
  };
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
  const report = syncAgentConfig(CLAUDE, paths);
  const agents = readFileSync(join(paths.freehandHome, "AGENTS.md"), "utf8");
  expect(agents.startsWith(MARKER)).toBe(true);
  expect(agents).toContain("Rule A\nRule B");
  expect(agents).toContain("@not-an-import"); // fenced lines stay as they are
  expect(names(report.linkedSkills)).toEqual(["deploy", "review"]);
  expect(lstatSync(join(paths.freehandHome, "skills", "deploy")).isSymbolicLink()).toBe(true);
});

it("does not touch the user's own AGENTS.md or skills", () => {
  mkdirSync(paths.freehandHome, { recursive: true });
  writeFileSync(join(paths.freehandHome, "AGENTS.md"), "my own rules\n");
  skill(paths.freehandHome, "deploy");
  const report = syncAgentConfig(CLAUDE, paths);
  expect(report.instructions).toBe("conflict");
  expect(readFileSync(join(paths.freehandHome, "AGENTS.md"), "utf8")).toBe("my own rules\n");
  expect(names(report.skippedSkills)).toEqual(["deploy"]);
  expect(names(report.linkedSkills)).toEqual(["review"]);

  const off = syncAgentConfig(OFF, paths);
  expect(off.removed).toEqual(["skills/review"]);
  expect(existsSync(join(paths.freehandHome, "skills", "deploy", "SKILL.md"))).toBe(true);
  expect(existsSync(join(paths.freehandHome, "AGENTS.md"))).toBe(true);
});

it("removes only what it added when turned off", () => {
  syncAgentConfig(CLAUDE, paths);
  const report = syncAgentConfig(OFF, paths);
  expect(report.instructions).toBe("removed");
  expect(report.removed.sort()).toEqual(["AGENTS.md", "skills/deploy", "skills/review"]);
  expect(existsSync(join(paths.claudeHome, "skills", "deploy", "SKILL.md"))).toBe(true);
});

it("drops links to skills that left ~/.claude", () => {
  syncAgentConfig(CLAUDE, paths);
  rmSync(join(paths.claudeHome, "skills", "review"), { recursive: true });
  const report = syncAgentConfig(CLAUDE, paths);
  expect(names(report.linkedSkills)).toEqual(["deploy"]);
  expect(report.removed).toEqual(["skills/review"]);
});

function codexSetup() {
  mkdirSync(paths.codexHome, { recursive: true });
  writeFileSync(join(paths.codexHome, "AGENTS.md"), "Codex rules\n");
  skill(paths.codexHome, "review"); // clashes with the Claude skill
  skill(paths.codexHome, "triage");
  skill(paths.codexHome, ".system"); // Codex's built-in skills
}

it("uses Codex instructions and skills, and skips .system", () => {
  codexSetup();
  const report = syncAgentConfig(CODEX, paths);
  expect(report.instructionsSource).toBe("codex");
  const agents = readFileSync(join(paths.freehandHome, "AGENTS.md"), "utf8");
  expect(agents.startsWith(markerFor("codex"))).toBe(true);
  expect(agents).toContain("Codex rules");
  expect(report.linkedSkills).toEqual([
    { name: "review", source: "codex" },
    { name: "triage", source: "codex" },
  ]);
  expect(existsSync(join(paths.freehandHome, "skills", ".system"))).toBe(false);
});

it("prefers Codex AGENTS.override.md", () => {
  codexSetup();
  writeFileSync(join(paths.codexHome, "AGENTS.override.md"), "Override rules\n");
  syncAgentConfig(CODEX, paths);
  expect(readFileSync(join(paths.freehandHome, "AGENTS.md"), "utf8")).toContain("Override rules");
});

it("lets Claude win a clash when both are on", () => {
  codexSetup();
  const report = syncAgentConfig(BOTH, paths);
  expect(report.instructionsSource).toBe("claude");
  expect(report.linkedSkills).toEqual([
    { name: "deploy", source: "claude" },
    { name: "review", source: "claude" },
    { name: "triage", source: "codex" },
  ]);
  expect(report.skippedSkills).toEqual([{ name: "review", source: "codex", reason: "the Claude skill with this name is linked" }]);
  expect(realpathSync(join(paths.freehandHome, "skills", "review"))).toBe(realpathSync(join(paths.claudeHome, "skills", "review")));
});

it("hands a skill and AGENTS.md over to Codex when Claude is turned off", () => {
  codexSetup();
  syncAgentConfig(BOTH, paths);
  const report = syncAgentConfig(CODEX, paths);
  expect(report.instructionsSource).toBe("codex");
  expect(report.removed).toEqual(["skills/deploy"]);
  expect(realpathSync(join(paths.freehandHome, "skills", "review"))).toBe(realpathSync(join(paths.codexHome, "skills", "review")));
});

it("does not rewrite unchanged files or links", () => {
  syncAgentConfig(CLAUDE, paths);
  const agents = join(paths.freehandHome, "AGENTS.md");
  const link = join(paths.freehandHome, "skills", "deploy");
  const before = [statSync(agents).mtimeMs, lstatSync(link).ino];
  syncAgentConfig(CLAUDE, paths);
  expect([statSync(agents).mtimeMs, lstatSync(link).ino]).toEqual(before);
});

it("watches the sources that are turned on, including Claude imports", () => {
  expect(watchTargets(OFF, paths).size).toBe(0);
  const targets = watchTargets(CLAUDE, paths);
  expect([...targets.get(paths.claudeHome)!].sort()).toEqual(["CLAUDE.md", "skills"]);
  expect([...targets.get(join(paths.claudeHome, "rules"))!].sort()).toEqual(["a.md", "b.md"]);
  expect([...targets.get(root)!]).toEqual(["claude.json"]);
  expect(targets.get(join(paths.claudeHome, "skills"))).toBeNull();
  const codex = watchTargets(CODEX, paths);
  expect([...codex.get(paths.codexHome)!].sort()).toEqual(["AGENTS.md", "AGENTS.override.md", "config.toml", "skills"]);
  expect(codex.has(paths.claudeHome)).toBe(false);
});

it("keeps the v0.1 Claude marker, so it still owns an AGENTS.md written by v0.1", () => {
  expect(MARKER).toBe("<!-- bb-plugin-freehand: generated from Claude config; edits are overwritten -->");
});
