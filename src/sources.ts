import { homedir } from "node:os";
import { join } from "node:path";

/** The agent configs the plugin can share with Freehand, in priority order: Claude wins a name clash. */
export const SOURCE_IDS = ["claude", "codex"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];
export const SOURCE_LABELS: Record<SourceId, string> = { claude: "Claude", codex: "Codex" };

export type SourceToggles = Record<SourceId, boolean>;

export interface SyncPaths {
  readonly freehandHome: string;
  readonly claudeHome: string;
  /** Claude's user config, which holds its user-scope `mcpServers`. */
  readonly claudeJson: string;
  /** Codex's home, which holds AGENTS.md, config.toml and skills/. */
  readonly codexHome: string;
}

export function defaultSyncPaths(env: NodeJS.ProcessEnv = process.env): SyncPaths {
  return {
    freehandHome: env.FREEHAND_HOME || join(homedir(), ".freehand"),
    claudeHome: env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"),
    claudeJson: env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, ".claude.json") : join(homedir(), ".claude.json"),
    codexHome: env.CODEX_HOME || join(homedir(), ".codex"),
  };
}

export function sourceHome(id: SourceId, paths: SyncPaths): string {
  return id === "claude" ? paths.claudeHome : paths.codexHome;
}
