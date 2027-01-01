import type { Correction } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function listCorrections(): Promise<Correction[]> {
  return (await requestApi("get", "/memory/corrections")).data;
}

export async function dismissCorrection(correctionId: string): Promise<void> {
  await requestApi("delete", "/memory/corrections/{correction_id}", {
    path: { correction_id: correctionId },
  });
}
