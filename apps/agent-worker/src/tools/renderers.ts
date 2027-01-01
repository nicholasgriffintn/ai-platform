import type { Extension, ToolRegistration } from "@earendil-works/pi-durable";
import type { WorkspaceTool } from "@ngriffin_uk/polychat-library-sandbox";
import type { Plugin } from "@opencode/plugin";
import z from "zod/v4";

export type RunHarnessTool = (tool: WorkspaceTool, rawInput: unknown) => Promise<string>;

const OPENCODE_REPLACED_TOOLS = new Set([
  "read",
  "write",
  "edit",
  "patch",
  "glob",
  "grep",
  "shell",
]);

export function toPiExtension(tools: readonly WorkspaceTool[], run: RunHarnessTool): Extension {
  const registrations: ToolRegistration[] = tools.map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: z.toJSONSchema(definition.inputSchema),
    replay: definition.effect === "read" ? "safe" : "unsafe",
    executionMode: "sequential",
    async execute(args) {
      return { output: [{ type: "text", text: await run(definition, args) }] };
    },
  }));

  return { name: "polychat.workspace", tools: registrations, sections: [] };
}

export function toOpenCodePlugin(
  tools: readonly WorkspaceTool[],
  run: RunHarnessTool,
): Plugin.Plugin {
  return {
    id: "polychat.workspace",
    async setup(context) {
      const transform = await context.tool.transform((editor) => {
        for (const existing of editor.list()) {
          if (OPENCODE_REPLACED_TOOLS.has(existing.name)) {
            editor.remove(existing.id);
          }
        }

        for (const definition of tools) {
          editor.add({
            name: definition.name,
            description: definition.description,
            input: definition.inputSchema,
            execute: async (input) => ({ content: await run(definition, input) }),
          });
        }
      });

      return () => transform.dispose();
    },
  };
}
