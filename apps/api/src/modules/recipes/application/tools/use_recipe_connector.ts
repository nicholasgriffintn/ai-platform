import {
  connectorOperationRequiresApprovalAsync,
  getConnectorProviderConfig,
  RECIPE_CONNECTOR_CONNECTION_KIND,
} from "@ngriffin_uk/polychat-ai-integrations";
import { pendingApproval } from "@ngriffin_uk/polychat-library-interactions";
import { operationIsGranted } from "@ngriffin_uk/polychat-library-policy";
import { requireToolEffects, type ToolEffectHints } from "@ngriffin_uk/polychat-library-tools";
import {
  recipeConnectorProviderSchema,
  teammateRunConfigurationSchema,
} from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { redactSensitiveTokens } from "@ngriffin_uk/polychat-utility-server/redaction";

import {
  retainComposioConnectorSession,
  resolveComposioRunAccount,
} from "~/modules/connectors/application/composio-run";
import { getRecipeConnectorAdapter } from "~/modules/connectors/application/connector-adapters";
import { authoriseConnectorOperation } from "~/modules/connectors/application/operation-approvals";
import {
  discoverRecipeConnectorTools,
  executeRecipeConnectorOperation,
} from "~/modules/connectors/application/operations";
import { ProviderConnectionRepository } from "~/modules/connectors/infrastructure/ProviderConnectionRepository";
import { getRecipeById } from "~/modules/recipes/application/catalog";
import {
  requireRecipeConnectorAccess,
  getRecipeConnectorParameters,
} from "~/modules/recipes/application/configuration";
import {
  getRecipeConfiguration,
  getActiveRecipeSetup,
  getRecipeAllowedConnectorOperations,
  getRecipeAllowedConnectorProviders,
  getRecipeExecutionChannel,
} from "~/modules/recipes/application/toolContext";
import { resolveTeammateConnectorAuthority } from "~/modules/teammates/application/connection-authority";
import {
  applyFunctionRequestContext,
  resolveRequestProjectId,
} from "~/modules/tools/application/request-context";
import { requireProjectAccess } from "~/modules/workspaces/application/access";
import {
  resolveAllowedProjectConnectorOperations,
  resolveProjectRecipeConnectorScope,
  type ProjectRecipeConnectorScope,
} from "~/modules/workspaces/application/projectRecipeConnectorScope";
import { WorkspaceRepository } from "~/modules/workspaces/infrastructure/WorkspaceRepository";
import type { IRequest } from "~/types";
import type { ApiToolDefinition } from "~/types/functions";

import { use_recipe_connector as use_recipe_connectorDescriptor } from "./definitions/use_recipe_connector";

function buildConnectorToolError(params: {
  provider: string;
  operation: unknown;
  error: AssistantError;
  savedConfiguration?: Record<string, unknown>;
}) {
  const outcome = params.error.context?.outcome;
  const retryable = params.error.context?.retryable === true;
  const recoverable = params.error.type === ErrorType.PARAMS_ERROR || retryable;
  const requiresUserAction = outcome === "unknown" && !retryable;

  return {
    status: "error",
    name: "use_recipe_connector",
    content: params.error.message,
    data: {
      provider: params.provider,
      operation: params.operation,
      errorType: params.error.type,
      statusCode: params.error.statusCode,
      ...(outcome === "unknown" || outcome === "not_applied"
        ? { outcome, retryable, requiresUserAction }
        : {}),
      ...(recoverable
        ? {
            recoverable: true,
            modelContext:
              "Retry with corrected params matching the discovered operation schema. Use savedConfiguration as defaults when available.",
            ...(params.savedConfiguration ? { savedConfiguration: params.savedConfiguration } : {}),
          }
        : {}),
    },
  };
}

function readConnectorOperationHints(input: unknown): ToolEffectHints | undefined {
  const provider = recipeConnectorProviderSchema.safeParse(isRecord(input) ? input.provider : null);

  if (!provider.success || !isRecord(input) || typeof input.operation !== "string") {
    return undefined;
  }

  const operation = getRecipeConnectorAdapter(provider.data)?.provider.operations.find(
    (candidate) => candidate.id === input.operation,
  );

  return operation
    ? { readOnly: operation.readOnly, destructive: operation.destructive }
    : undefined;
}

async function connectorOperationAsksForApproval(
  input: unknown,
  request: IRequest,
): Promise<boolean> {
  const call = applyFunctionRequestContext({
    args: input,
    functionName: use_recipe_connectorDescriptor.name,
    requestOptions: request.request?.options,
  });
  const provider = recipeConnectorProviderSchema.safeParse(isRecord(call) ? call.provider : null);
  const operation =
    isRecord(call) && typeof call.operation === "string" ? call.operation.trim() : "";

  return provider.success && operation
    ? connectorOperationRequiresApprovalAsync(request.env, provider.data, operation)
    : false;
}

export const use_recipe_connector: ApiToolDefinition = {
  ...use_recipe_connectorDescriptor,
  effects: {
    ...requireToolEffects("use_recipe_connector", use_recipe_connectorDescriptor.effects),
    hints: readConnectorOperationHints,
    asksForApproval: connectorOperationAsksForApproval,
  },
  execute: async (args, context) => {
    const request = context.request;

    if (!request.context || !request.user?.id) {
      throw new Error("Signed-in user context is required for recipe connector tools");
    }

    const parsedProvider = recipeConnectorProviderSchema.safeParse(args.provider);

    if (!parsedProvider.success) {
      return {
        status: "error",
        name: "use_recipe_connector",
        content: "Choose a supported recipe connector provider.",
        data: { provider: args.provider },
      };
    }

    const provider = parsedProvider.data;
    const savedConfiguration = getRecipeConfiguration(request.request?.options);
    const activeRecipe = getActiveRecipeSetup(request.request?.options);
    const recipe = activeRecipe ? getRecipeById(activeRecipe.id) : undefined;
    const projectId =
      request.memoryScope?.type === "project"
        ? request.memoryScope.projectId
        : (resolveRequestProjectId(request) ?? undefined);
    const recipeAllowedConnectorProviders = getRecipeAllowedConnectorProviders(
      request.request?.options,
    );
    let projectConnectorScope: ProjectRecipeConnectorScope | undefined;

    if (projectId) {
      await requireProjectAccess(request.context, projectId);
      const capabilities = await request.context.repositories
        .get(WorkspaceRepository)
        .listProjectCapabilities(projectId);

      projectConnectorScope = resolveProjectRecipeConnectorScope(capabilities);
    }

    const allowedConnectorProviders = projectConnectorScope
      ? projectConnectorScope.providers.filter(
          (candidate) =>
            !recipeAllowedConnectorProviders || recipeAllowedConnectorProviders.includes(candidate),
        )
      : recipeAllowedConnectorProviders;
    const runConfiguration = teammateRunConfigurationSchema.safeParse(
      request.request?.resolved_configuration,
    );
    const teammateAuthority = request.request?.teammate_context_id
      ? await resolveTeammateConnectorAuthority({
          context: request.context,
          contextId: request.request.teammate_context_id,
          userId: request.user.id,
          provider,
          ...(runConfiguration.success
            ? { admittedGrants: runConfiguration.data.connectionGrants }
            : {}),
        })
      : undefined;

    if (allowedConnectorProviders && !allowedConnectorProviders.includes(provider)) {
      return {
        status: "error",
        name: "use_recipe_connector",
        content: `The ${provider || "requested"} connector is not enabled for this recipe.`,
        data: {
          provider,
          allowedConnectorProviders,
        },
      };
    }

    const recipeAllowedConnectorOperations = getRecipeAllowedConnectorOperations(
      request.request?.options,
      provider,
    );
    const allowedConnectorOperations = resolveAllowedProjectConnectorOperations({
      projectScope: projectConnectorScope,
      provider,
      recipeOperations: recipeAllowedConnectorOperations ?? undefined,
    });
    const providerConfig = getConnectorProviderConfig(provider);
    const configuredAllowedOperations =
      allowedConnectorOperations ??
      providerConfig?.operations.map((operation) => operation.id) ??
      [];
    const effectiveAllowedOperations = teammateAuthority
      ? configuredAllowedOperations.filter((candidate) =>
          operationIsGranted(teammateAuthority.allowedOperations, candidate),
        )
      : configuredAllowedOperations;
    const operation = typeof args.operation === "string" ? args.operation.trim() : "";

    await requireRecipeConnectorAccess(
      request.context.env,
      recipe,
      savedConfiguration,
      provider,
      operation || undefined,
    );
    const useCase = typeof args.useCase === "string" ? args.useCase.trim() : "";
    const channel = getRecipeExecutionChannel(request.request?.options) ?? "web";
    const unattended = channel === "scheduled" || channel === "event";

    if (!operation && !useCase) {
      return {
        status: "error",
        name: "use_recipe_connector",
        content: "Provide useCase to discover tools, or operation to execute a discovered tool.",
        data: { provider },
      };
    }

    if (operation && !operationIsGranted(effectiveAllowedOperations, operation)) {
      return {
        status: "error",
        name: "use_recipe_connector",
        content: `The ${provider || "requested"} connector operation is not enabled for this recipe.`,
        data: {
          provider,
          operation,
          allowedConnectorOperations: effectiveAllowedOperations,
        },
      };
    }

    if (
      operation &&
      unattended &&
      (await connectorOperationRequiresApprovalAsync(request.context.env, provider, operation))
    ) {
      return {
        status: "error",
        name: "use_recipe_connector",
        content: `${provider} ${operation} needs the person's approval, which an unattended run cannot ask for. Leave it out and carry on; it can be run from a chat.`,
        data: { provider, operation, unattended: true, approvalRequired: true },
      };
    }

    if (!operation && providerConfig && providerConfig.auth.authType !== "composio") {
      return {
        status: "success",
        name: "use_recipe_connector",
        content: `${providerConfig.name} operations are listed. Call again with an exact operation and schema-valid params.`,
        data: {
          provider,
          operations: providerConfig.operations
            .filter((candidate) => operationIsGranted(effectiveAllowedOperations, candidate.id))
            .map((candidate) => ({
              id: candidate.id,
              access: candidate.access,
              inputSchema: candidate.inputSchema ?? null,
            })),
        },
      };
    }

    if (!operation) {
      try {
        const discovery = await discoverRecipeConnectorTools({
          context: request.context,
          userId: request.user.id,
          provider,
          useCase,
          allowedOperations: effectiveAllowedOperations,
          completionId: request.request?.completion_id ?? context.completionId,
          recipeId: activeRecipe?.id,
          installationId: activeRecipe?.installationId,
          projectId,
          teammateContextId: request.request?.teammate_context_id,
          connectedAccountId: teammateAuthority?.connectedAccountId,
          requireSelectedAccount: unattended,
        });

        return {
          status: "success",
          name: "use_recipe_connector",
          content:
            "Connector tools discovered. Choose the exact operation and pass its schema-valid params with this sessionId. Identifiers are operation-specific unless the schemas explicitly describe the same identifier.",
          data: discovery,
        };
      } catch (error) {
        if (error instanceof AssistantError) {
          return buildConnectorToolError({
            provider,
            operation: "discover",
            error,
          });
        }

        throw error;
      }
    }

    let data: unknown;

    try {
      const params = getRecipeConnectorParameters(recipe, args.params, savedConfiguration);
      const scope = {
        completionId: request.request?.completion_id ?? context.completionId,
        conversationId: request.request?.completion_id ?? context.completionId,
        recipeId: activeRecipe?.id,
        installationId: activeRecipe?.installationId,
        projectId,
        teammateContextId: request.request?.teammate_context_id,
      };
      const resolvedRunAccount =
        providerConfig?.auth.authType === "composio"
          ? await resolveComposioRunAccount({
              context: request.context,
              userId: request.user.id,
              provider: providerConfig,
              operationId: operation,
              connectedAccountId: teammateAuthority?.connectedAccountId,
              sessionId: args.sessionId,
              requireSelectedAccount: unattended,
              scope,
            })
          : undefined;
      const localConnection =
        providerConfig?.auth.authType === "api_key" &&
        teammateAuthority?.credentialSource !== "public"
          ? (teammateAuthority?.connection ??
            (await request.context.repositories
              .get(ProviderConnectionRepository)
              .getConnection(request.user.id, provider, RECIPE_CONNECTOR_CONNECTION_KIND)))
          : undefined;

      if (localConnection && localConnection.status !== "connected") {
        throw new AssistantError("Connector is not connected", ErrorType.AUTHORISATION_ERROR, 403);
      }

      const approval = await authoriseConnectorOperation({
        context: request.context,
        userId: request.user.id,
        provider,
        operation,
        arguments: params ?? {},
        connectedAccountId: resolvedRunAccount?.connectedAccount.id ?? localConnection?.id,
        authorityRevision: teammateAuthority?.grantRevision,
        channel,
        scope,
        approvalId: request.request?.connector_approval_id,
      });

      if (approval.required && !approval.approved) {
        if (typeof args.sessionId === "string") {
          retainComposioConnectorSession(request.context, args.sessionId);
        }

        return {
          status: "pending",
          name: "use_recipe_connector",
          content: `Approval is required before ${provider} can run ${operation}.`,
          data: {
            approvalRequired: true,
            approvalId: approval.approval?.id,
            provider,
            operation,
            argumentSummary: redactSensitiveTokens(params ?? {}),
            expiresAt: approval.approval?.expiresAt,
            humanInTheLoop: pendingApproval({
              interactionId: context.toolCallId,
              toolName: "use_recipe_connector",
            }),
          },
        };
      }

      const executionParams = approval.arguments ?? params;

      data = await executeRecipeConnectorOperation({
        context: request.context,
        userId: request.user.id,
        request: {
          provider,
          operation,
          params: executionParams,
          sessionId: typeof args.sessionId === "string" ? args.sessionId : undefined,
          connectedAccountId: teammateAuthority?.connectedAccountId,
          credentialSource: teammateAuthority?.credentialSource,
        },
        scope,
      });
    } catch (error) {
      if (error instanceof AssistantError) {
        return buildConnectorToolError({
          provider,
          operation,
          error,
          savedConfiguration,
        });
      }

      throw error;
    }

    return {
      status: "success",
      name: "use_recipe_connector",
      content: "Connector operation completed",
      data: isRecord(data) && "data" in data ? data.data : data,
    };
  },
};
