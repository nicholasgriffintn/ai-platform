import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { base64ToBuffer } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { buildMultipartInput } from "@ngriffin_uk/polychat-utility-server/multipart-input";

import type { ProviderRuntime } from "../../../runtime.js";
import type { ImageEditRequest } from "../index.js";
import { ModelImageProvider } from "./ModelImageProvider.js";

const EDIT_CACHE_TTL_SECONDS = 3360;

export class WorkersAiImageProvider extends ModelImageProvider {
  constructor(runtime: ProviderRuntime) {
    super(runtime, "workers-ai");
  }

  async edit({ env, user, model, prompt, image }: ImageEditRequest): Promise<Uint8Array> {
    const { multipart } = await buildMultipartInput({ prompt }, [
      {
        field: "input_image_0",
        data: await image.arrayBuffer(),
        filename: "image.png",
        contentType: image.type || "image/png",
      },
    ]);
    const result = await this.runtime.providers.resolve("inference", this.name, { env }).run({
      env,
      user,
      model,
      input: { multipart },
      gateway: {
        skipCache: false,
        cacheTtl: EDIT_CACHE_TTL_SECONDS,
        metadata: { email: user?.email ?? null },
      },
    });

    if (!isRecord(result) || typeof result.image !== "string" || !result.image) {
      throw new AssistantError("Workers AI returned no edited image", ErrorType.PROVIDER_ERROR);
    }

    return base64ToBuffer(result.image);
  }
}
