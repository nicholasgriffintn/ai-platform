import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { MarkdownConversionOptions } from "@ngriffin_uk/polychat-schemas";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { getDocumentConversionProvider } from "~/infrastructure/providers/capabilities/conversion";

const logger = getLogger({ prefix: "services/documents/convert" });

export async function convertBlobToMarkdownViaCloudflare(
  { env, user }: Pick<ServiceContext, "env" | "user">,
  blob: Blob,
  documentName?: string,
  conversionOptions?: MarkdownConversionOptions,
): Promise<{ result?: string; error?: string }> {
  try {
    return {
      result: await getDocumentConversionProvider({ env, user: user ?? undefined }).toMarkdown({
        env,
        user: user ?? undefined,
        name: documentName || "document",
        blob,
        options: conversionOptions,
      }),
    };
  } catch (error) {
    logger.error("Error converting document to markdown:", { error });

    return { error: getErrorMessage(error) };
  }
}
