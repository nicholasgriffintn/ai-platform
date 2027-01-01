import type { GeneratedSpeech } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export class AudioService {
  async generateSpeech(input: string, options?: { store?: boolean }): Promise<GeneratedSpeech> {
    const generated = await requestApi("post", "/audio/speech", {
      body: { input, store: options?.store ?? true },
      timeoutMs: null,
    });

    return generated.response;
  }
}
