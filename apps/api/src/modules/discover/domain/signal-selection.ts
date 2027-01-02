import { readDeviceActivitySource } from "./device-activity";
import { keepPositiveDiscoverResults, type DiscoverResearchResult } from "./research";
import {
  isDiscoverFirstPartySignal,
  isDiscoverNewsSignal,
  isDiscoverPublicSignal,
  listDiscoverSignalOperations,
} from "./signal-catalogue";
import { DISCOVER_SIGNAL_GROUPS, type DiscoverSignal } from "./signal-sources/types";

export interface DiscoverSignalSelectionInput {
  signals: readonly DiscoverSignal[];
  connectedProviders: ReadonlySet<string>;
  excludedProviders: ReadonlySet<string>;
  includedProviders: ReadonlySet<string>;
  supports: (providerId: string, operation: string) => boolean;
  hasLocation: boolean;
}

export interface DiscoverSignalSelection {
  selected: DiscoverSignal[];
  unsupported: DiscoverSignal[];
}

export function selectDiscoverSignals(
  input: DiscoverSignalSelectionInput,
): DiscoverSignalSelection {
  const selected: DiscoverSignal[] = [];
  const unsupported: DiscoverSignal[] = [];
  const providerByGroup = new Map<string, string>();

  for (const signal of input.signals) {
    if (
      input.excludedProviders.has(signal.providerId) ||
      (signal.needsLocation && !input.hasLocation)
    ) {
      continue;
    }

    if (isDiscoverPublicSignal(signal)) {
      if (input.includedProviders.has(signal.providerId)) {
        selected.push(signal);
      }

      continue;
    }

    if (isDiscoverFirstPartySignal(signal)) {
      selected.push(signal);
      continue;
    }

    if (!input.connectedProviders.has(signal.providerId)) {
      continue;
    }

    if (
      !listDiscoverSignalOperations(signal).every((operation) =>
        input.supports(signal.providerId, operation),
      )
    ) {
      unsupported.push(signal);
      continue;
    }

    if (DISCOVER_SIGNAL_GROUPS[signal.group].oneOf) {
      const chosen = providerByGroup.get(signal.group);

      if (chosen && chosen !== signal.providerId) {
        continue;
      }

      providerByGroup.set(signal.group, signal.providerId);
    }

    selected.push(signal);
  }

  return { selected, unsupported };
}

export function keepUsedDiscoverDocuments<
  T extends { signalId: string; providerId: string; items: readonly DiscoverResearchResult[] },
>(
  documents: readonly T[],
  input: {
    selected: readonly DiscoverSignal[];
    excludedProviders: readonly string[];
    positiveNews: boolean;
  },
): T[] {
  const used = new Set(input.selected.map((signal) => signal.id));

  return documents
    .filter(
      (document) =>
        used.has(document.signalId) ||
        (readDeviceActivitySource(document.providerId) !== null &&
          !input.excludedProviders.includes(document.providerId)),
    )
    .map((document) =>
      input.positiveNews && isDiscoverNewsSignal(document.signalId)
        ? { ...document, items: keepPositiveDiscoverResults(document.items) }
        : document,
    );
}

export function listDiscoverSignalProviders(
  signals: readonly DiscoverSignal[],
): { providerId: string; title: string; description: string; group: string }[] {
  const seen = new Map<
    string,
    { providerId: string; title: string; description: string; group: string }
  >();

  for (const signal of signals) {
    if (!seen.has(signal.providerId)) {
      seen.set(signal.providerId, {
        providerId: signal.providerId,
        title: signal.title.replace(/ (top artists|shelf|week ahead|newsletters|Reader)$/u, ""),
        description: signal.description,
        group: signal.group,
      });
    }
  }

  return [...seen.values()];
}
