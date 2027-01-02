import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { redactSensitiveTokens } from "@ngriffin_uk/polychat-utility-server/redaction";

const logger = getLogger({ prefix: "ai-providers/errors" });

function formatResponseStatus(response: Response): string {
  return [response.status, response.statusText].filter(Boolean).join(" ");
}

async function readResponseBody(response: Response): Promise<string> {
  return response.text().catch(() => "");
}

export async function formatProviderError(source: unknown, message: string): Promise<string> {
  if (source instanceof Response) {
    const status = formatResponseStatus(source);
    const body = redactSensitiveTokens(await readResponseBody(source));
    const detail = [status, body].filter(Boolean).join(" - ");

    return detail ? `${message}: ${detail}` : message;
  }

  if (source instanceof Error) {
    return `${message}: ${redactSensitiveTokens(source.message)}`;
  }

  if (typeof source === "string") {
    return `${message}: ${redactSensitiveTokens(source)}`;
  }

  return message;
}

export async function withConcealedProviderError<T>(
  message: string,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AssistantError && error.type === ErrorType.CONFIGURATION_ERROR) {
      throw error;
    }

    logger.error(message, {
      errorType: error instanceof AssistantError ? error.type : "unknown",
    });

    if (error instanceof AssistantError) {
      throw new AssistantError(message, error.type, error.statusCode, {
        retryAfterMs: error.context?.retryAfterMs,
      });
    }

    throw new AssistantError(message, ErrorType.EXTERNAL_API_ERROR);
  }
}
