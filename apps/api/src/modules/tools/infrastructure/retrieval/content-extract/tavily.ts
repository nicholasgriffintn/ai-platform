import { fetchProviderJson } from "@ngriffin_uk/polychat-ai-providers";

import type {
  ContentExtractParams,
  ExtractedContentPayload,
} from "~/modules/tools/application/retrieval/content-extract-port";
import type { IRequest } from "~/types";

export async function extractWithTavily(
  params: ContentExtractParams,
  req: IRequest,
): Promise<ExtractedContentPayload> {
  if (!req.env.TAVILY_API_KEY) {
    throw new Error("Tavily API key not configured");
  }

  return fetchProviderJson<ExtractedContentPayload>("tavily", "https://api.tavily.com/extract", {
    apiKey: req.env.TAVILY_API_KEY,
    body: {
      urls: params.urls,
      extract_depth: params.extract_depth || "basic",
      include_images: params.include_images || false,
    },
  });
}
