import {
  machineActivityResponseSchema,
  machineActivitySchema,
  machineForgetResponseSchema,
  machineHeartbeatSchema,
  environmentListSchema,
  machineRecordSchema,
  type MachineActivity,
  type MachineActivityResponse,
  type MachineHeartbeat,
  type MachineRecord,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export class MachineService {
  async fetchMachines(): Promise<MachineRecord[]> {
    return environmentListSchema
      .parse(
        await requestApi("get", "/environments", { query: { kind: "machine" }, timeoutMs: 10000 }),
      )
      .data.flatMap((environment) => (environment.kind === "machine" ? [environment.detail] : []));
  }

  async heartbeat(input: MachineHeartbeat): Promise<MachineRecord | null> {
    return machineRecordSchema.nullable().parse(
      await requestApi("post", "/machines/heartbeat", {
        body: machineHeartbeatSchema.parse(input),
        timeoutMs: 10000,
      }),
    );
  }

  async forget(machineId: string): Promise<void> {
    machineForgetResponseSchema.parse(
      await requestApi("delete", "/environments/{environment_id}", {
        path: { environment_id: machineId },
        query: { kind: "machine" },
        timeoutMs: 10000,
      }),
    );
  }

  async shareActivity(machineId: string, input: MachineActivity): Promise<MachineActivityResponse> {
    return machineActivityResponseSchema.parse(
      await requestApi("patch", "/machines/{machine_id}/activity", {
        path: { machine_id: machineId },
        body: machineActivitySchema.parse(input),
        timeoutMs: 10000,
      }),
    );
  }

  async forgetActivity(machineId: string): Promise<void> {
    machineForgetResponseSchema.parse(
      await requestApi("delete", "/machines/{machine_id}/activity", {
        path: { machine_id: machineId },
        timeoutMs: 10000,
      }),
    );
  }
}
