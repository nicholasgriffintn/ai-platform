import { MutationCache, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { type PolychatMutationMeta, resolveMutationErrorNotice } from "./mutation-meta.js";

function notifyMutationError(
  meta: PolychatMutationMeta | undefined,
  error: Error,
  variables: unknown,
): void {
  const notice = meta?.errorToast && resolveMutationErrorNotice(meta.errorToast, error, variables);

  if (notice) {
    toast.error(notice.message, { description: notice.description });
  }
}

async function invalidateMutationQueries(
  client: QueryClient,
  meta: PolychatMutationMeta,
  variables: unknown,
  data: unknown,
): Promise<void> {
  const queryKeys =
    typeof meta.invalidates === "function"
      ? meta.invalidates(variables, data)
      : (meta.invalidates ?? []);
  const invalidation = Promise.all(
    queryKeys.map((queryKey) => client.invalidateQueries({ queryKey })),
  );

  if (meta.awaitInvalidation) {
    await invalidation;
  }
}

export function createPolychatMutationCache(): MutationCache {
  return new MutationCache({
    onError: (error, variables, _context, mutation) =>
      notifyMutationError(mutation.meta, error, variables),
    onSettled: (data, error, variables, _context, mutation, { client }) => {
      const meta = mutation.meta;

      return meta && (!error || meta.invalidateOn === "settled")
        ? invalidateMutationQueries(client, meta, variables, data)
        : undefined;
    },
  });
}
