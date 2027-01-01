import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";

import {
  type MutationErrorToast,
  resolveMutationErrorNotice,
  typedMutationOptions,
} from "../lib/mutations/mutation-meta.js";

interface MutationAction {
  work: () => Promise<unknown>;
  errorToast: MutationErrorToast;
}

export function useMutationAction() {
  const { mutateAsync } = useMutation(
    typedMutationOptions({
      networkMode: "always",
      mutationFn: ({ work }: MutationAction) => work(),
      meta: {
        errorToast: (error, { errorToast }) =>
          resolveMutationErrorNotice(errorToast, error, undefined),
      },
    }),
  );

  const run = useCallback(
    async (errorToast: MutationErrorToast, work: () => Promise<unknown>): Promise<void> => {
      await mutateAsync({ errorToast, work });
    },
    [mutateAsync],
  );

  const attempt = useCallback(
    (errorToast: MutationErrorToast, work: () => Promise<unknown>): Promise<boolean> =>
      run(errorToast, work).then(
        () => true,
        () => false,
      ),
    [run],
  );

  return { run, attempt };
}
