export type ProbabilityTone = "strong" | "middling" | "weak";

export function probabilityTone(probability: number): ProbabilityTone {
  if (probability >= 0.75) {
    return "strong";
  }

  return probability >= 0.4 ? "middling" : "weak";
}

export const PROBABILITY_FILL_CLASS: Record<ProbabilityTone, string> = {
  strong: "bg-success",
  middling: "bg-attention",
  weak: "bg-failure",
};
