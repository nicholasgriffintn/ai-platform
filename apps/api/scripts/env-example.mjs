import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { envVariableGroups } from "../src/config/env.ts";

const file = fileURLToPath(new URL("../.dev.vars.example", import.meta.url));

const content = Object.entries(envVariableGroups)
  .map(([title, variables]) => {
    const lines = Object.entries(variables).map(([name, schema]) => {
      const example = schema.meta()?.example;

      return typeof example === "string" ? `${name}=${example}` : `# ${name}=`;
    });

    return [`### ${title}`, "", ...lines, ""].join("\n");
  })
  .join("\n");

if (!process.argv.includes("--check")) {
  writeFileSync(file, content);
} else if (readFileSync(file, "utf8") !== content) {
  console.error(
    "apps/api/.dev.vars.example is out of date. Run `pnpm --filter @assistant/api env:example`.",
  );
  process.exit(1);
}
