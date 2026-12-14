import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error untyped .mjs build script
import { edits, patchSource } from "../scripts/patch-acp-steer.mjs";

const MARK = "/* freehand: steer queues until the turn ends */";
const CALL = "requestSteerCancel(session);";
const root = join(__dirname, "..");
const sdkDist = join(root, "node_modules", "@get-bb", "plugin-sdk", "dist");
const bridges = ["provider-bridge-acp.js", "provider-bridge-acp-next.js"].filter((n) => existsSync(join(sdkDist, n)));

/** Undo the patch so the test exercises the real SDK text, not a hand-written copy. */
const unpatch = (src: string): string =>
  (edits as { from: string; to: string }[]).reduce((out, { from, to }) => out.replace(to, from), src);

it("finds at least one bridge file to test", () => {
  expect(bridges.length).toBeGreaterThan(0);
});

describe.each(bridges)("patchSource on %s", (name) => {
  const patched = readFileSync(join(sdkDist, name), "utf8");
  const unpatched = unpatch(patched);

  it("builds an unpatched fixture that still has the cancel calls", () => {
    expect(unpatched.split(CALL).length - 1).toBe(2);
    expect(unpatched).not.toContain(MARK);
  });

  it("removes the cancel calls and reproduces the installed file", () => {
    const out = patchSource(unpatched);
    expect(out).not.toContain(CALL);
    expect(out).toContain(MARK);
    expect(out).toBe(patched);
  });

  it("is idempotent on a patched source", () => {
    expect(patchSource(patched)).toBe(patched);
  });
});

it("throws when a snippet is missing", () => {
  expect(() => patchSource("")).toThrow(/expected 1 match, found 0/);
});

it("keeps the built host bundle free of requestSteerCancel", () => {
  const host = join(root, "dist", "host.js");
  if (!existsSync(host)) return;
  expect(readFileSync(host, "utf8")).not.toContain("requestSteerCancel(");
});
