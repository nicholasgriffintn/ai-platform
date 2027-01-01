export function scoreHigherIsBetter(
  value: number | undefined,
  thresholds: readonly number[],
): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  const index = thresholds.findIndex((threshold) => value >= threshold);

  if (index >= 0) {
    return thresholds.length - index + 1;
  }

  return value > 0 ? 1 : undefined;
}

export function scoreLowerIsBetter(
  value: number | undefined,
  thresholds: readonly number[],
): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  const index = thresholds.findIndex((threshold) => value <= threshold);

  if (index >= 0) {
    return thresholds.length - index + 1;
  }

  return value > 0 ? 1 : undefined;
}
