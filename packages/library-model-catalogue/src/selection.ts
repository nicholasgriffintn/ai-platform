import type { UpstreamModel } from "./upstream.js";

const SNAPSHOT_SUFFIX =
  /^(.+?)[-_:@]((?:19|20)\d{2}[-_]?\d{2}[-_]?\d{2}|(?:19|20)\d{2}[-_]\d{2}|\d{4})$/;
const ALIAS_SUFFIX = /^(.+?)[-_:](?:latest|0)$/i;

function snapshotBase(modelId: string): string | null {
  return SNAPSHOT_SUFFIX.exec(modelId)?.[1] ?? null;
}

function releasedAt(model: UpstreamModel): number {
  return Date.parse(model.last_updated ?? model.release_date ?? "") || 0;
}

export function selectOfferedModels(
  models: readonly UpstreamModel[],
  pinnedIds: ReadonlySet<string>,
): UpstreamModel[] {
  const active = models.filter((model) => model.status !== "deprecated");
  const undated = new Set(
    active
      .filter((model) => snapshotBase(model.id) === null)
      .flatMap((model) => [model.id, ALIAS_SUFFIX.exec(model.id)?.[1] ?? model.id]),
  );
  const newestSnapshots = new Map<string, UpstreamModel>();

  for (const model of active) {
    const base = snapshotBase(model.id);
    const newest = base ? newestSnapshots.get(base) : undefined;

    if (base && (!newest || releasedAt(model) > releasedAt(newest))) {
      newestSnapshots.set(base, model);
    }
  }

  return active.filter((model) => {
    const base = snapshotBase(model.id);

    return (
      base === null ||
      pinnedIds.has(model.id) ||
      (!undated.has(base) && newestSnapshots.get(base) === model)
    );
  });
}
