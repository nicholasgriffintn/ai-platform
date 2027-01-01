import catalogueData from "./data/index.js";
import { composioToolkitCatalogueSchema, type ConfiguredComposioToolkit } from "./schema.js";

const catalogue = composioToolkitCatalogueSchema.parse(catalogueData);

export const configuredComposioToolkits: Record<string, ConfiguredComposioToolkit> =
  catalogue.toolkits;

export function getConfiguredComposioToolkit(
  providerId: string,
): ConfiguredComposioToolkit | undefined {
  return configuredComposioToolkits[providerId];
}

export function requireConfiguredComposioToolkit(providerId: string): ConfiguredComposioToolkit {
  const toolkit = getConfiguredComposioToolkit(providerId);

  if (!toolkit) {
    throw new Error(`Composio toolkit ${providerId} is not configured`);
  }

  return toolkit;
}

export function listConfiguredComposioToolkits(): ConfiguredComposioToolkit[] {
  return Object.values(configuredComposioToolkits);
}
