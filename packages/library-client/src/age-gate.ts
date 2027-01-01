import type { AgeGateResponse } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function getAgeGate(): Promise<AgeGateResponse> {
  return requestApi("get", "/auth/age");
}

export function confirmAge(birthDate: string): Promise<AgeGateResponse> {
  return requestApi("post", "/auth/age", { body: { birth_date: birthDate } });
}
