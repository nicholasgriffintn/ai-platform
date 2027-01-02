import type { DocumentConversionProvider } from "@ngriffin_uk/polychat-ai-providers";

import { providerLibrary } from "../library";
import type { ProviderFactoryContext } from "../registry/types";

const DEFAULT_CONVERSION_PROVIDER = "workers-ai";

export function getDocumentConversionProvider(
  context: ProviderFactoryContext,
  providerName = DEFAULT_CONVERSION_PROVIDER,
): DocumentConversionProvider {
  return providerLibrary.resolve("conversion", providerName, context);
}
