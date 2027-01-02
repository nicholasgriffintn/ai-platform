import type { MarkdownConversionOptions } from "@ngriffin_uk/polychat-schemas";

import type { ProviderEnv, ProviderUser } from "../../env.js";

export interface DocumentConversionRequest {
  env: ProviderEnv;
  user?: Pick<ProviderUser, "id">;
  name: string;
  blob: Blob;
  options?: MarkdownConversionOptions;
}

export interface DocumentConversionProvider {
  readonly name: string;
  toMarkdown(request: DocumentConversionRequest): Promise<string>;
}
