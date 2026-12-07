import type { PluginProviderDeclaration } from "@get-bb/plugin-sdk";

export const FREEHAND_PROVIDER_ID = "freehand";

/** Options read from plugin settings and turned into the launch command. */
export interface FreehandLaunchOptions {
  readonly command: string;
  readonly provider: string;
  readonly model: string;
  readonly apiBase: string;
}

/** Freehand takes per-process overrides before the `acp` subcommand. */
export function freehandArgs(options: FreehandLaunchOptions): string[] {
  const args: string[] = [];
  if (options.provider !== "") args.push("--provider", options.provider);
  if (options.model !== "") args.push("--model", options.model);
  if (options.apiBase !== "") args.push("--api-base", options.apiBase);
  args.push("acp");
  return args;
}

export function freehandProviderDeclaration(
  options: FreehandLaunchOptions,
): PluginProviderDeclaration {
  return {
    id: FREEHAND_PROVIDER_ID,
    displayName: "Freehand",
    icon: "./icons/freehand.svg",
    strings: {
      signInHint: "Run `freehand login` on the machine to sign in.",
      expiredHint:
        "Your Freehand sign-in expired. Run `freehand login`, then reload.",
      installUrl: "https://github.com/microsoft/FreeHand#install",
    },
    experimental_bridgeOptions: {
      acpDialect: "acp",
      acpLaunchSpec: {
        displayName: "Freehand",
        command: options.command,
        args: freehandArgs(options),
        env: {},
      },
    },
    models: { scope: "host" },
    maintenance: { health: true, usage: false, installation: false },
    capabilities: {
      supportsServiceTier: false,
      supportsNativeUserQuestion: false,
      supportsManualCompaction: false,
      supportsThreadArchive: false,
      supportsThreadRename: false,
      fork: "none",
      // Freehand has no sandbox or approval prompts: every command runs as the user.
      permissionModes: ["full"],
      reasoningLevels: ["low", "medium", "high", "xhigh", "max"],
    },
    composerActions: [],
  };
}
