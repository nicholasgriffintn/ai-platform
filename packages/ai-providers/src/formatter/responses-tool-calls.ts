import { HOSTED_MCP_APPROVAL_TOOL_NAME } from "@ngriffin_uk/polychat-schemas";

import { readGoogleThoughtSignature } from "../utils/googleThoughtSignatures.js";
import { fromPerplexityAgentToolName } from "../utils/perplexityAgentToolNames.js";

export function extractOpenAIResponsesToolCalls(output: any): any[] {
  if (!Array.isArray(output)) {
    return [];
  }

  return output.flatMap((item: any) => {
    if (item?.type === "function_call" && (item.call_id || item.id) && item.name) {
      return [
        {
          id: item.call_id || item.id,
          type: "function",
          function: {
            name: fromPerplexityAgentToolName(item.name),
            arguments: item.arguments || "{}",
          },
          ...(readGoogleThoughtSignature(item)
            ? { thought_signature: readGoogleThoughtSignature(item) }
            : {}),
        },
      ];
    }

    if (
      item?.type === "mcp_approval_request" &&
      typeof item.id === "string" &&
      typeof item.server_label === "string" &&
      typeof item.name === "string"
    ) {
      return [
        {
          id: item.id,
          type: "function",
          function: {
            name: HOSTED_MCP_APPROVAL_TOOL_NAME,
            arguments: JSON.stringify({
              approvalRequestId: item.id,
              serverLabel: item.server_label,
              toolName: item.name,
              arguments: item.arguments,
            }),
          },
        },
      ];
    }

    return [];
  });
}
