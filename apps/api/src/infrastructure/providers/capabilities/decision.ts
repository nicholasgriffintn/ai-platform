import { providerLibrary } from "../library";

export function listConfigurableDecisionProviders(): string[] {
  return providerLibrary.list("decision").map((provider) => provider.name);
}

export function getDecisionProviderVendor(providerId: string): string | undefined {
  return providerLibrary
    .list("decision")
    .find((provider) => provider.name === providerId || provider.aliases?.includes(providerId))
    ?.metadata?.vendor;
}
