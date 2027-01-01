import {
  connectorOperationsForAccessAsync,
  getConnectorProviderConfig,
  isAgentIdentityProvider,
  type ComposioOperationsEnvironment,
} from "@ngriffin_uk/polychat-ai-integrations";
import type { RecipeConnectorProvider } from "@ngriffin_uk/polychat-schemas";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";

import { listRecipeConnectorSummaries } from "./index";

export interface ConnectedConnector {
  id: RecipeConnectorProvider;
  name: string;
  agentIdentity: boolean;
}

export async function listConnectedConnectors(
  context: ServiceContext,
  userId: number,
): Promise<ConnectedConnector[]> {
  const connectors = await listRecipeConnectorSummaries({ context, userId, status: "connected" });

  return connectors.map((connector) => {
    const config = getConnectorProviderConfig(connector.id);

    return {
      id: connector.id,
      name: connector.name,
      agentIdentity: config ? isAgentIdentityProvider(config) : false,
    };
  });
}

export async function providerOperationsForAccess(
  env: ComposioOperationsEnvironment,
  provider: RecipeConnectorProvider,
  access: "read" | "write",
): Promise<string[]> {
  const config = getConnectorProviderConfig(provider);

  return config ? connectorOperationsForAccessAsync(env, config, access) : [];
}
