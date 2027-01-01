import {
  speechModelListResponseSchema,
  type SavedSpeechVoice,
  type SpeechModelOption,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export const speechVoicesService = {
  async listModels(): Promise<SpeechModelOption[]> {
    return speechModelListResponseSchema.parse(await requestApi("get", "/audio/speech/models"))
      .models;
  },
  async create({
    name,
    sample,
    consent,
  }: {
    name: string;
    sample: File;
    consent: true;
  }): Promise<SavedSpeechVoice> {
    const form = new FormData();

    form.append("name", name);
    form.append("sample", sample);
    form.append("consent", String(consent));

    return (await requestApi("post", "/audio/voices", { body: form, timeoutMs: null })).voice;
  },
  async delete(voiceId: string): Promise<void> {
    await requestApi("delete", "/audio/voices/{voice_id}", { path: { voice_id: voiceId } });
  },
};
