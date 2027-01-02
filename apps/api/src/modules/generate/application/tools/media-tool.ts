import { extendPreservingAccessors } from "@ngriffin_uk/polychat-utility-core";

import type { MediaArgs, MediaInput, MediaResponse } from "~/modules/generate/application/media";
import type { ApiToolDefinition, FunctionToolDescriptor } from "~/types/functions";

export function mediaTool<TArgs extends MediaArgs>(
  descriptor: FunctionToolDescriptor,
  generate: (input: MediaInput<TArgs>) => Promise<MediaResponse>,
): ApiToolDefinition {
  return extendPreservingAccessors<FunctionToolDescriptor, Pick<ApiToolDefinition, "execute">>(
    descriptor,
    {
      execute: (args, { request, completionId, appUrl }) =>
        generate({
          completion_id: completionId,
          app_url: appUrl,
          env: request.env,
          context: request.context,
          args,
          user: request.user,
        }),
    },
  );
}
