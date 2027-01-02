import {
  CAPABILITY_DISCOVERY_DATA_KEY,
  CAPABILITY_DISCOVERY_TOOL_NAME,
  capabilityDiscoveryResultSchema,
  RESPONSE_TOOL_ACTIVATION_DATA_KEY,
  responseToolActivationSchema,
  SKILL_LOAD_TOOL_NAME,
} from "@ngriffin_uk/polychat-schemas";

import {
  expandFunctionToolNames,
  getFunctionToolCatalogue,
} from "~/modules/tools/application/catalogue";
import { PermissionChecker } from "~/modules/tools/application/permissions";
import type { ChatMode, IUser, Message } from "~/types";

const permissionChecker = new PermissionChecker();

const ACTIVATING_TOOL_NAMES = new Set<string>([
  CAPABILITY_DISCOVERY_TOOL_NAME,
  SKILL_LOAD_TOOL_NAME,
]);

function collectDiscoveredToolNames(
  result: Pick<Message, "data" | "name">,
  toolNames: Set<string>,
): void {
  const parsed = capabilityDiscoveryResultSchema.safeParse(
    result.data?.[CAPABILITY_DISCOVERY_DATA_KEY],
  );

  if (!parsed.success) {
    return;
  }

  for (const item of parsed.data.items) {
    if (item.state === "ready" && item.invocation.availableNow && item.invocation.autoActivate) {
      toolNames.add(item.invocation.toolName);
    }
  }
}

export function getResponseScopedCapabilityToolNames(
  results: readonly Pick<Message, "data" | "name" | "status">[],
): string[] {
  const toolNames = new Set<string>();

  for (const result of results) {
    if (result.status !== "success" || !ACTIVATING_TOOL_NAMES.has(result.name ?? "")) {
      continue;
    }

    collectDiscoveredToolNames(result, toolNames);

    const activated = responseToolActivationSchema.safeParse(
      result.data?.[RESPONSE_TOOL_ACTIVATION_DATA_KEY],
    );

    if (activated.success) {
      for (const toolName of activated.data) {
        toolNames.add(toolName);
      }
    }
  }

  return expandFunctionToolNames([...toolNames]);
}

export function getPreviouslyActivatedToolNames(params: {
  messages: readonly Message[];
  enabledToolNames: readonly string[];
  projectTools?: readonly string[];
  settingsDisabledTools: readonly string[];
  mode?: ChatMode;
  user?: IUser;
}): string[] {
  if (!params.enabledToolNames.some((toolName) => ACTIVATING_TOOL_NAMES.has(toolName))) {
    return [];
  }

  return getResponseScopedCapabilityToolNames(params.messages).filter((toolName) => {
    const tool = getFunctionToolCatalogue().find(toolName);

    return (
      tool !== undefined &&
      (tool.system || !params.projectTools || params.projectTools.includes(toolName)) &&
      permissionChecker.checkToolActivation({
        toolName,
        mode: params.mode,
        user: params.user,
        toolType: tool.type,
        toolPermissions: tool.permissions,
        settingsDisabledTools: params.settingsDisabledTools,
      }).allowed
    );
  });
}

export function canActivateOnDemand(
  toolName: string,
  enabledToolNames: ReadonlySet<string>,
  inProjectScope: boolean,
): boolean {
  const tool = getFunctionToolCatalogue().find(toolName);

  return (
    tool !== undefined &&
    !tool.system &&
    !inProjectScope &&
    enabledToolNames.has(CAPABILITY_DISCOVERY_TOOL_NAME)
  );
}
