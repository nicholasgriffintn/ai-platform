import { Cron } from "croner";

const NUMERIC_CRON_EXPRESSION = /^[\d*,/-]+(?:\s+[\d*,/-]+){4}$/;

export function isSupportedCronExpression(cronExpression: string): boolean {
  const expression = cronExpression.trim();

  if (!NUMERIC_CRON_EXPRESSION.test(expression)) {
    return false;
  }

  try {
    return new Cron(expression, { mode: "5-part", domAndDow: true }).getPattern() !== undefined;
  } catch {
    return false;
  }
}
