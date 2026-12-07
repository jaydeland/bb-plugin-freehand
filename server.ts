import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { freehandProviderDeclaration } from "./src/declaration.js";

/** Registers Microsoft Freehand (`freehand acp`) as a bb agent provider. */
export default async function freehandPlugin(bb: BbPluginApi): Promise<void> {
  const settings = bb.settings.define({
    command: {
      type: "string",
      label: "Freehand executable",
      description:
        "Path or name of the freehand CLI. Use an absolute path if bb does not see your shell PATH.",
      default: "freehand",
    },
    provider: {
      type: "string",
      label: "Model provider",
      description:
        "Optional --provider override: openai-responses, openai-chat, anthropic or copilot. Empty uses Freehand's config.",
      default: "",
    },
    model: {
      type: "string",
      label: "Model",
      description: "Optional --model override. Empty uses Freehand's default.",
      default: "",
    },
    apiBase: {
      type: "string",
      label: "API base URL",
      description: "Optional --api-base override, for a gateway or local model.",
      default: "",
    },
  });

  const toOptions = (values: Record<string, unknown>) => {
    return {
      command: String(values.command ?? "freehand").trim() || "freehand",
      provider: String(values.provider ?? "").trim(),
      model: String(values.model ?? "").trim(),
      apiBase: String(values.apiBase ?? "").trim(),
    };
  };

  const initial = await settings.get();
  let registration = bb.providers.register(
    freehandProviderDeclaration(toOptions(initial)),
  );
  settings.onChange((next) => {
    registration.dispose();
    registration = bb.providers.register(
      freehandProviderDeclaration(toOptions(next)),
    );
  });
}
