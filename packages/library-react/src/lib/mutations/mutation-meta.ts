import { getErrorMessage } from "@ngriffin_uk/polychat-utility-core";
import type { QueryKey, UseMutationOptions } from "@tanstack/react-query";

export interface MutationErrorNotice {
  message: string;
  description?: string;
}

type MutationErrorResolver<TVariables> = {
  resolve(error: Error, variables: TVariables): MutationErrorNotice | undefined;
}["resolve"];

type SuccessInvalidationResolver<TData, TVariables> = {
  resolve(variables: TVariables, data: TData): readonly QueryKey[];
}["resolve"];

type SettledInvalidationResolver<TVariables> = {
  resolve(variables: TVariables): readonly QueryKey[];
}["resolve"];

export type MutationErrorToast<TVariables = unknown> = string | MutationErrorResolver<TVariables>;

export function resolveMutationErrorNotice(
  errorToast: MutationErrorToast,
  error: Error,
  variables: unknown,
): MutationErrorNotice | undefined {
  return typeof errorToast === "string"
    ? { message: getErrorMessage(error, errorToast) }
    : errorToast(error, variables);
}

type MutationInvalidation<TData, TVariables> =
  | {
      invalidateOn?: "success";
      invalidates?: readonly QueryKey[] | SuccessInvalidationResolver<TData, TVariables>;
    }
  | {
      invalidateOn: "settled";
      invalidates: readonly QueryKey[] | SettledInvalidationResolver<TVariables>;
    };

export type PolychatMutationMeta<TData = unknown, TVariables = unknown> = MutationInvalidation<
  TData,
  TVariables
> & {
  errorToast?: MutationErrorToast<TVariables>;
  awaitInvalidation?: boolean;
};

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: PolychatMutationMeta;
  }
}

export type TypedMutationOptions<TData, TError, TVariables, TContext> = Omit<
  UseMutationOptions<TData, TError, TVariables, TContext>,
  "meta"
> & { meta: PolychatMutationMeta<TData, TVariables> };

export function typedMutationOptions<
  TData = unknown,
  TError = Error,
  TVariables = void,
  TContext = unknown,
>(
  options: TypedMutationOptions<TData, TError, TVariables, TContext>,
): UseMutationOptions<TData, TError, TVariables, TContext> {
  return options;
}
