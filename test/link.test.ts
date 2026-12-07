import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { dirLinkType, isInside, isLinkInto, linkDir, removeLink, stripLongPathPrefix } from "../src/link.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "freehand-link-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("uses a junction on Windows and a directory symlink elsewhere", () => {
  expect(dirLinkType("win32")).toBe("junction");
  expect(dirLinkType("darwin")).toBe("dir");
  expect(dirLinkType("linux")).toBe("dir");
});

it("checks Windows paths with path.relative, not a '/' prefix", () => {
  const w = path.win32;
  expect(isInside("C:\\Users\\a\\.claude\\skills\\x", "C:\\Users\\a\\.claude", w)).toBe(true);
  expect(isInside("c:\\users\\a\\.claude\\skills\\x", "C:\\Users\\a\\.claude", w)).toBe(true); // case-insensitive drive and path
  expect(isInside("C:\\Users\\a\\.claude-old\\x", "C:\\Users\\a\\.claude", w)).toBe(false);
  expect(isInside("D:\\Users\\a\\.claude\\x", "C:\\Users\\a\\.claude", w)).toBe(false);
  expect(isInside("C:\\Users\\a\\..foo", "C:\\Users\\a", w)).toBe(true);
});

it("checks POSIX paths the same way", () => {
  const p = path.posix;
  expect(isInside("/home/a/.claude/skills/x", "/home/a/.claude", p)).toBe(true);
  expect(isInside("/home/a/.claude-old/x", "/home/a/.claude", p)).toBe(false);
  expect(isInside("/home/a/.claude", "/home/a/.claude", p)).toBe(true);
});

it("removes the long-path prefix that Windows junctions report", () => {
  expect(stripLongPathPrefix("\\\\?\\C:\\Users\\a\\.claude\\skills\\x")).toBe("C:\\Users\\a\\.claude\\skills\\x");
  expect(stripLongPathPrefix("\\\\?\\UNC\\server\\share\\x")).toBe("\\\\server\\share\\x");
  expect(stripLongPathPrefix("/home/a/x")).toBe("/home/a/x");
});

it("links a folder, sees the link as its own, and removes only the link", () => {
  const source = join(root, "claude", "skills", "deploy");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "x");
  const target = join(root, "freehand", "deploy");
  mkdirSync(join(root, "freehand"));
  linkDir(source, target);
  expect(realpathSync(target)).toBe(realpathSync(source));
  expect(isLinkInto(target, [join(root, "claude")])).toBe(true);
  expect(isLinkInto(target, [join(root, "codex")])).toBe(false);
  removeLink(target);
  expect(lstatSync(target, { throwIfNoEntry: false })).toBeUndefined();
  expect(existsSync(join(source, "SKILL.md"))).toBe(true);
});

it("does not treat a real folder or a link elsewhere as its own", () => {
  mkdirSync(join(root, "own"));
  expect(isLinkInto(join(root, "own"), [root])).toBe(false);
  mkdirSync(join(root, "claude-old"));
  symlinkSync(join(root, "claude-old"), join(root, "link"), "dir");
  expect(isLinkInto(join(root, "link"), [join(root, "claude")])).toBe(false);
});
