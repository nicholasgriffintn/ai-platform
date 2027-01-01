import {
  standingApprovalId,
  standingApprovalSchema,
  polyLookAroundSchema,
  type PolyAgenda,
  type PolyLookAround,
  type UpdatePolyLookAround,
  type PolyHandoffDisagreement,
  type StandingApproval,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export class PolyService {
  async readPolyAgenda(): Promise<PolyAgenda> {
    return requestApi("get", "/poly/agenda");
  }

  async disagreeWithPolyHandoff(handoffId: string): Promise<PolyHandoffDisagreement> {
    return requestApi("post", "/poly/handoffs/{handoff_id}/disagree", {
      path: { handoff_id: handoffId },
    });
  }

  async setPolyLookAround(input: UpdatePolyLookAround): Promise<PolyLookAround> {
    return polyLookAroundSchema.parse(
      await requestApi("patch", "/poly/look-around", { body: input }),
    );
  }

  async grantPolyStandingApproval(interactionId: string): Promise<StandingApproval> {
    return standingApprovalSchema.parse(
      await requestApi("post", "/approvals/standing", { body: { interaction_id: interactionId } }),
    );
  }

  async revokePolyStandingApproval(toolName: string, destination: string): Promise<void> {
    await requestApi("delete", "/approvals/standing/{standing_approval_id}", {
      path: { standing_approval_id: standingApprovalId(toolName, destination) },
    });
  }
}
