import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { callDurableObject, getDurableObjectStub } from "~/infrastructure/durable-objects/client";
import type { IEnv } from "~/types";

import type { SiteRuntimeResult, SiteRuntimeRpc } from "./runtime";

export async function callSiteRuntime<T>(
  env: IEnv,
  siteId: string,
  call: (runtime: SiteRuntimeRpc) => Promise<SiteRuntimeResult<T>>,
): Promise<T> {
  const stub = getDurableObjectStub(env.SITES_RUNTIME, siteId);

  if (!stub) {
    throw new AssistantError("App storage is not configured", ErrorType.CONFIGURATION_ERROR, 503);
  }

  const result = await callDurableObject(() => call(stub));

  if (result.ok === false) {
    throw new AssistantError(result.error, result.type, result.status);
  }

  return result.value;
}
