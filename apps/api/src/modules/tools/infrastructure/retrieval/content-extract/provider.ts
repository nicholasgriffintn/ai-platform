import type {
  ContentExtractParams,
  ContentExtractProvider,
} from "~/modules/tools/application/retrieval/content-extract-port";
import { isBrowserRenderingConfigured } from "~/modules/tools/infrastructure/browser-rendering";
import type { IRequest } from "~/types";

export function resolveContentExtractProvider(
  params: ContentExtractParams,
  req: IRequest,
): ContentExtractProvider {
  if (params.provider && params.provider !== "auto") {
    return params.provider;
  }

  if (req.env.TAVILY_API_KEY) {
    return "tavily";
  }

  if (isBrowserRenderingConfigured(req.env)) {
    return "cloudflare";
  }

  if (req.env.GREENPT_API_KEY) {
    return "greenpt";
  }

  return "tavily";
}
