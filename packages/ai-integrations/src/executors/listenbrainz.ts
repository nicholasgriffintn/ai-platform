import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { createConnectorJsonClient } from "./http";
import { getNumberParam, getStringParam, limitPositiveInteger } from "./params";

const fetchListenBrainzJson = createConnectorJsonClient("https://api.listenbrainz.org/1");
const LISTENBRAINZ_RANGES = new Set([
  "week",
  "month",
  "quarter",
  "half_yearly",
  "year",
  "all_time",
]);

export async function executeListenBrainzOperation(
  username: string,
  operation: string,
  params: Record<string, unknown>,
) {
  const user = encodeURIComponent(getStringParam(params, "user") ?? username.trim());
  const count = limitPositiveInteger(getNumberParam(params, "limit"), 20, 100);

  if (!user) {
    throw new AssistantError("user is required", ErrorType.PARAMS_ERROR, 400);
  }

  if (operation === "get_recent_listens") {
    return fetchListenBrainzJson({ path: `/1/user/${user}/listens?count=${count}`, token: "" });
  }

  if (operation === "get_top_artists") {
    const range = getStringParam(params, "range") ?? "month";

    if (!LISTENBRAINZ_RANGES.has(range)) {
      throw new AssistantError("range is not a ListenBrainz range", ErrorType.PARAMS_ERROR, 400);
    }

    return fetchListenBrainzJson({
      path: `/1/stats/user/${user}/artists?count=${count}&range=${range}`,
      token: "",
    });
  }

  throw new AssistantError("Unsupported ListenBrainz operation", ErrorType.PARAMS_ERROR, 400);
}
