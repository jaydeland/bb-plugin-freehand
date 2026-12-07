import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  experimental_captureBridgeJsonRpcOutput as captureBridgeJsonRpcOutput,
  experimental_formatConformanceReport as formatConformanceReport,
  experimental_runBridgeConformance as runBridgeConformance,
} from "@get-bb/plugin-sdk/provider-bridge/testing";
import type { CapturedBridgeJsonRpcOutput } from "@get-bb/plugin-sdk/provider-bridge/testing";
import { experimental_providerBridge } from "../src/host.js";
import {
  FREEHAND_PROVIDER_ID,
  freehandProviderDeclaration,
} from "../src/declaration.js";

const FAKE_FREEHAND = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/fake-freehand.mjs",
);

let output: CapturedBridgeJsonRpcOutput;
let workspaceDir: string;

beforeEach(() => {
  workspaceDir = mkdtempSync(join(tmpdir(), "bb-freehand-conformance-"));
  output = captureBridgeJsonRpcOutput();
});

afterEach(() => {
  output.restore();
  rmSync(workspaceDir, { recursive: true, force: true });
});

it("passes the canonical protocol suite with the plugin's launch spec", async () => {
  const declaration = freehandProviderDeclaration({
    command: FAKE_FREEHAND,
    provider: "anthropic",
    model: "claude-opus-5-5",
    apiBase: "",
  });
  const bridgeOptions = declaration.experimental_bridgeOptions as {
    acpLaunchSpec: { env: Record<string, string> };
  };
  // Match what `freehand acp` advertises: session/load, no session/fork.
  bridgeOptions.acpLaunchSpec.env = { FAKE_ACP_LOAD_SESSION: "1" };

  const report = await runBridgeConformance({
    transport: {
      send: (line) => experimental_providerBridge.handleLine(line),
      takeMessages: output.takeMessages,
    },
    providerId: FREEHAND_PROVIDER_ID,
    session: {
      cwd: workspaceDir,
      promptInput: [{ type: "text", text: "say hello", mentions: [] }],
      zeroWorkPromptInput: [{ type: "text", text: "/compact", mentions: [] }],
      interruptiblePromptInput: [{ type: "text", text: "hang", mentions: [] }],
      options: {
        permissionMode: "full",
        permissionScope: "full",
        approvalReviewer: null,
        permissionEscalation: null,
        providerOptions: bridgeOptions,
      },
    },
    timeoutMs: 10_000,
  });

  output.restore();
  console.info(`freehand bridge conformance:\n${formatConformanceReport(report)}`);
  // The generic ACP bridge handshake always offers fork "tip"; Freehand has no
  // session/fork, and the plugin declares fork "none" so bb never sends one.
  const KNOWN_GAPS = new Set(["session/fork-identity", "session/fork-identity-announced"]);
  const failed = report.results
    .filter((r) => r.status === "fail" && !KNOWN_GAPS.has(r.id))
    .map((r) => `${r.id}: ${r.detail}`);
  expect(failed).toEqual([]);
  expect(declaration.capabilities.fork).toBe("none");
}, 60_000);
