import type {
  DeviceAuthorisation,
  DeviceAuthorisationDecision,
  DeviceAuthorisationDecisionResult,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export class DeviceAuthorisationService {
  async getDeviceAuthorisation(userCode: string): Promise<DeviceAuthorisation> {
    return requestApi("get", "/auth/device/{userCode}", { path: { userCode } });
  }

  async decideDeviceAuthorisation(
    userCode: string,
    decision: DeviceAuthorisationDecision["decision"],
  ): Promise<DeviceAuthorisationDecisionResult> {
    return requestApi("post", "/auth/device/{userCode}/decision", {
      path: { userCode },
      body: { decision },
    });
  }
}
