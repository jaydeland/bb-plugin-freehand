import { mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConfigWatcher } from "../src/watch.js";

let root: string;
let watcher: ConfigWatcher | undefined;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "freehand-watch-"));
});
afterEach(() => {
  watcher?.close();
  rmSync(root, { recursive: true, force: true });
});

const settle = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("calls back once after a burst of changes to a watched file", async () => {
  const onChange = vi.fn();
  watcher = new ConfigWatcher(onChange, 100);
  watcher.update(new Map([[root, new Set(["CLAUDE.md"])]]));
  await settle(50);
  for (let i = 0; i < 3; i++) writeFileSync(join(root, "CLAUDE.md"), `v${i}`);
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1), { timeout: 3000 });
  await settle(250);
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("sees a save that replaces the file", async () => {
  const onChange = vi.fn();
  writeFileSync(join(root, "CLAUDE.md"), "v0");
  watcher = new ConfigWatcher(onChange, 50);
  watcher.update(new Map([[root, new Set(["CLAUDE.md"])]]));
  await settle(50);
  writeFileSync(join(root, "tmp"), "v1");
  renameSync(join(root, "tmp"), join(root, "CLAUDE.md"));
  await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 3000 });
});

it("ignores other files in a watched folder", async () => {
  const onChange = vi.fn();
  watcher = new ConfigWatcher(onChange, 50);
  watcher.update(new Map([[root, new Set(["CLAUDE.md"])]]));
  await settle(50);
  writeFileSync(join(root, "notes.txt"), "x");
  await settle(400);
  expect(onChange).not.toHaveBeenCalled();
});

it("skips missing folders and keeps watchers for the same targets", () => {
  watcher = new ConfigWatcher(() => {}, 50);
  mkdirSync(join(root, "skills"));
  const targets = new Map<string, Set<string> | null>([
    [join(root, "skills"), null],
    [join(root, "missing"), null],
  ]);
  watcher.update(targets);
  expect(watcher.watching).toBe(1);
  watcher.update(new Map(targets));
  expect(watcher.watching).toBe(1);
  watcher.close();
  expect(watcher.watching).toBe(0);
});
