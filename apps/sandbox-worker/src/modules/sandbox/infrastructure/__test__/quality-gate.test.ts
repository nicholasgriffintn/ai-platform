import { describe, expect, it } from "vitest";

import { selectQualityGateCommands } from "../coding-agent/quality-gate";

function executed(command: string, exitCode = 0, stderr = "") {
  return {
    command,
    cwd: "/workspace/repo",
    result: { success: exitCode === 0, exitCode, stdout: "", stderr },
  };
}

describe("selectQualityGateCommands", () => {
  it("re-runs the safe validation commands the agent ran, including ones that failed", () => {
    const commands = selectQualityGateCommands([
      executed("pnpm lint"),
      executed("pnpm typecheck", 2),
      executed("pnpm install"),
      executed("git status"),
      executed("pnpm verify", 1, "ERR_PNPM_NO_SCRIPT  Missing script: verify"),
      executed("pnpm lint"),
    ]);

    expect(commands.map(({ command }) => command)).toEqual(["pnpm typecheck", "pnpm lint"]);
  });
});
