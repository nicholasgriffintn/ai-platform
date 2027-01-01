import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

const COMPILER_PLUGIN_NAME = "vite:react-compiler";

export function reactCompiler(): Plugin {
  const compiler = react({ compiler: true }).find(
    (plugin): plugin is Plugin =>
      Boolean(plugin) &&
      typeof plugin === "object" &&
      "name" in plugin &&
      plugin.name === COMPILER_PLUGIN_NAME,
  );

  if (!compiler) {
    throw new Error(`@vitejs/plugin-react no longer provides ${COMPILER_PLUGIN_NAME}`);
  }

  return compiler;
}
