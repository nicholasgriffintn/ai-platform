import { Cron } from "croner";

const SECOND_MS = 1_000;

function parseCron(expression: string, timezone = "UTC"): Cron {
  return new Cron(expression, { timezone, mode: "5-part", domAndDow: true });
}

export function nextCronOccurrence(
  expression: string,
  after: Date,
  timezone?: string,
): Date | null {
  return parseCron(expression, timezone).nextRun(after);
}

export function isCronOccurrence(expression: string, date: Date, timezone?: string): boolean {
  const before = new Date(date.getTime() - SECOND_MS);

  return nextCronOccurrence(expression, before, timezone)?.getTime() === date.getTime();
}

export function recentCronOccurrences(params: {
  expression: string;
  start: Date;
  end: Date;
  limit: number;
  timezone?: string;
}): Date[] {
  return parseCron(params.expression, params.timezone)
    .previousRuns(params.limit, new Date(params.end.getTime() + SECOND_MS))
    .filter((date) => date >= params.start)
    .reverse();
}
