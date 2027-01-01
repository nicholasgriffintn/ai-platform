import type { BrowserSession, SubmitBrowserApproval } from "@ngriffin_uk/polychat-schemas";

import { actOnEnvironment, readEnvironmentOfKind, removeEnvironment } from "./environments.js";
import { isNotFoundError } from "./errors.js";

export async function fetchBrowserSession(id: string): Promise<BrowserSession> {
  const environment = await readEnvironmentOfKind("browser", id).catch((error: unknown) => {
    throw new Error(
      isNotFoundError(error)
        ? "This browser session is no longer available."
        : "Browser state could not be refreshed.",
      { cause: error },
    );
  });

  return environment.detail;
}

export async function submitBrowserApproval(
  id: string,
  input: SubmitBrowserApproval,
): Promise<void> {
  await actOnEnvironment(
    id,
    { action: "approve", request_id: input.requestId, response: input.response },
    "browser",
  ).catch((error: unknown) => {
    throw new Error(
      "The response was not confirmed. Refresh the browser request before trying again.",
      { cause: error },
    );
  });
}

export async function stopBrowserSession(id: string): Promise<void> {
  await actOnEnvironment(id, { action: "stop" }, "browser").catch((error: unknown) => {
    throw new Error("Browser cancellation could not be confirmed. Refresh its state.", {
      cause: error,
    });
  });
}

export async function destroyBrowserSession(id: string): Promise<void> {
  await removeEnvironment(id, "browser").catch((error: unknown) => {
    throw new Error("The browser could not be closed. Refresh its state before trying again.", {
      cause: error,
    });
  });
}
