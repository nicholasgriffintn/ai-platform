import { describe, expect, it } from "vitest";

import { predictionAdapter } from "../capabilities/chat/adapters/prediction.js";
import { workersAdapter } from "../capabilities/chat/adapters/workers.js";
import { formatProviderResponse } from "./responses.js";

describe("generated media without storage", () => {
  it("refuses to return base64 media that could not be marked", async () => {
    await expect(
      formatProviderResponse(
        { name: "workers-ai", adapter: workersAdapter },
        { image: "aGVsbG8=" },
        { modalities: { input: ["text"], output: ["image"] } },
      ),
    ).rejects.toThrow("private storage");
  });

  it("refuses to hand back a provider URL that could not be marked", async () => {
    await expect(
      formatProviderResponse(
        { name: "replicate", adapter: predictionAdapter },
        { output: ["https://replicate.delivery/a/out.mp4"] },
        { modalities: { input: ["text"], output: ["video"] } },
      ),
    ).rejects.toThrow("private storage");
  });
});
