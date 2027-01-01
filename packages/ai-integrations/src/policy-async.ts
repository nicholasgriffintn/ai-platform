import { createAuthorisationPass } from "@ngriffin_uk/polychat-library-policy";
import type { RecipeConnectorProvider } from "@ngriffin_uk/polychat-schemas";

import {
  loadToolkitOperation,
  loadToolkitOperations,
  type ComposioOperationsEnvironment,
} from "./composio/operations-loader.js";
import {
  getConnectorProviderConfig,
  isAgentIdentityProvider,
  type ConnectorOperationAccess,
  type ConnectorOperationConfig,
  type ConnectorProviderConfig,
} from "./providers.js";

const isUnattendedOperation = createAuthorisationPass("connector.unattended");

function toConnectorOperationConfig(
  operation: Awaited<ReturnType<typeof loadToolkitOperation>>,
): ConnectorOperationConfig | undefined {
  if (!operation) {
    return undefined;
  }

  return {
    id: operation.id,
    access: operation.access,
    readOnly: operation.readOnly,
    destructive: operation.destructive,
    idempotent: operation.idempotent,
    openWorld: operation.openWorld,
    isImportant: operation.isImportant,
    authConfigIds: operation.authConfigIds,
  };
}

export async function getConnectorOperationConfigAsync(
  env: ComposioOperationsEnvironment,
  providerId: RecipeConnectorProvider,
  operation: string,
): Promise<ConnectorOperationConfig | undefined> {
  const provider = getConnectorProviderConfig(providerId);

  if (!provider) {
    return undefined;
  }

  if (provider.auth.authType !== "composio") {
    return provider.operations.find((item) => item.id === operation);
  }

  const loaded = await loadToolkitOperation(env, providerId, operation);

  return toConnectorOperationConfig(loaded);
}

export async function isConnectorOperationSupportedAsync(
  env: ComposioOperationsEnvironment,
  providerId: RecipeConnectorProvider,
  operation: string,
): Promise<boolean> {
  return Boolean(await getConnectorOperationConfigAsync(env, providerId, operation));
}

export async function isConnectorOperationWriteAsync(
  env: ComposioOperationsEnvironment,
  providerId: RecipeConnectorProvider,
  operation: string,
): Promise<boolean> {
  const config = await getConnectorOperationConfigAsync(env, providerId, operation);

  return config?.access === "write";
}

export async function connectorOperationRequiresApprovalAsync(
  env: ComposioOperationsEnvironment,
  providerId: RecipeConnectorProvider,
  operation: string,
): Promise<boolean> {
  const config = await getConnectorOperationConfigAsync(env, providerId, operation);
  const provider = getConnectorProviderConfig(providerId);

  return !isUnattendedOperation({
    supported: Boolean(config),
    access: config?.access ?? "",
    destructive: config?.destructive === true,
    agentIdentity: provider ? isAgentIdentityProvider(provider) : false,
  });
}

export async function getConnectorProviderOperationAccessAsync(
  env: ComposioOperationsEnvironment,
  provider: ConnectorProviderConfig,
): Promise<ConnectorOperationAccess | "mixed"> {
  if (provider.auth.authType !== "composio") {
    const accessLevels = new Set(provider.operations.map((operation) => operation.access));

    if (accessLevels.size === 0) {
      return "read";
    }

    if (accessLevels.size === 1) {
      return accessLevels.has("write") ? "write" : "read";
    }

    return "mixed";
  }

  const data = await loadToolkitOperations(env, provider.id);
  const accessLevels = new Set((data?.operations ?? []).map((operation) => operation.access));

  if (accessLevels.size === 0) {
    return "read";
  }

  if (accessLevels.size === 1) {
    return accessLevels.has("write") ? "write" : "read";
  }

  return "mixed";
}

export async function connectorOperationsForAccessAsync(
  env: ComposioOperationsEnvironment,
  provider: ConnectorProviderConfig,
  access: ConnectorOperationAccess,
): Promise<string[]> {
  const agentIdentity = isAgentIdentityProvider(provider);

  if (provider.auth.authType !== "composio") {
    return provider.operations
      .filter(
        (operation) =>
          (agentIdentity || !operation.destructive) &&
          (access === "write" || operation.access === "read"),
      )
      .map((operation) => operation.id)
      .sort();
  }

  const data = await loadToolkitOperations(env, provider.id);
  const operations = data?.operations ?? [];

  return operations
    .filter(
      (operation) =>
        (agentIdentity || !operation.destructive) &&
        (access === "write" || operation.access === "read"),
    )
    .map((operation) => operation.id)
    .sort();
}
