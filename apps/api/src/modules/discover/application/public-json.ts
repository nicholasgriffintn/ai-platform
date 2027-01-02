import { safeParseJson } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  fetchFollowingSafeRedirects,
  readResponseTextWithinLimit,
} from "@ngriffin_uk/polychat-utility-server/http";

export const PUBLIC_RESPONSE_BYTES = 5_000_000;
const PUBLIC_USER_AGENT = "Polychat/1.0 (https://polychat.app)";

export async function readPublicJson(title: string, url: string): Promise<unknown> {
  const response = await fetchFollowingSafeRedirects(url, {
    headers: { accept: "application/json", "user-agent": PUBLIC_USER_AGENT },
  });

  if (!response.ok) {
    await response.body?.cancel();
    throw new AssistantError(
      `${title} answered with ${response.status}`,
      ErrorType.PROVIDER_ERROR,
      502,
    );
  }

  const body = await readResponseTextWithinLimit(response, PUBLIC_RESPONSE_BYTES);
  const parsed = safeParseJson<unknown>(body);

  if (parsed === null) {
    throw new AssistantError(`${title} did not answer with JSON`, ErrorType.PROVIDER_ERROR, 502);
  }

  return parsed;
}
