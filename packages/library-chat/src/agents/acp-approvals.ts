import type {
  PermissionOption,
  PermissionOptionKind,
  RequestPermissionRequest,
  ToolCallUpdate,
  ToolKind,
} from "@agentclientprotocol/sdk/unstable";
import type {
  AgentApproval,
  AgentApprovalDecision,
  PermissionMode,
} from "@ngriffin_uk/polychat-schemas";
import { stripControlCharacters } from "@ngriffin_uk/polychat-utility-core";

import { describeToolCall, isFileChange, readCommand } from "./acp-items.js";

const DETAIL_LIMIT = 8000;
const READ_ONLY_KINDS: ReadonlySet<ToolKind> = new Set(["read", "search", "think"]);

const DECISION_OPTIONS: Record<
  Exclude<AgentApprovalDecision, "cancel">,
  readonly PermissionOptionKind[]
> = {
  accept: ["allow_once"],
  accept_for_session: ["allow_always"],
  decline: ["reject_once", "reject_always"],
};

export function findPermissionOption(
  options: readonly PermissionOption[],
  decision: Exclude<AgentApprovalDecision, "cancel">,
): PermissionOption | undefined {
  return options.find((option) => DECISION_OPTIONS[decision].includes(option.kind));
}

function isWithinDirectory(path: string, directory: string): boolean {
  return path.startsWith(`${directory}/`) && !path.split("/").includes("..");
}

export function isAllowedByMode(
  toolCall: ToolCallUpdate,
  mode: PermissionMode,
  cwd: string,
): boolean {
  if (mode === "full_access") {
    return true;
  }

  const kind = toolCall.kind ?? "other";
  const locations = toolCall.locations ?? [];

  if (
    locations.length === 0 ||
    !locations.every((location) => isWithinDirectory(location.path, cwd))
  ) {
    return false;
  }

  return READ_ONLY_KINDS.has(kind) || (mode === "auto_accept_edits" && isFileChange(kind));
}

export function readApproval(
  requestId: string,
  request: RequestPermissionRequest,
  cwd: string,
): AgentApproval {
  const { toolCall, options, sessionId } = request;
  const command = readCommand(toolCall);
  const kind = toolCall.kind ?? "other";
  const decisions: AgentApprovalDecision[] = [];

  if (findPermissionOption(options, "accept")) {
    decisions.push("accept");
  }

  if (kind !== "switch_mode" && findPermissionOption(options, "accept_for_session")) {
    decisions.push("accept_for_session");
  }

  decisions.push("decline", "cancel");

  return {
    requestId,
    threadId: sessionId,
    kind: command ? "command_execution" : isFileChange(kind) ? "file_change" : "permissions",
    title: stripControlCharacters(toolCall.title ?? null)?.slice(0, 200) ?? "Use a tool",
    detail: stripControlCharacters(describeToolCall(toolCall))?.slice(0, DETAIL_LIMIT) ?? null,
    command: stripControlCharacters(command)?.slice(0, 4000) ?? null,
    cwd,
    decisions,
    requestedAt: new Date().toISOString(),
  };
}
