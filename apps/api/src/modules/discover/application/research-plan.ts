import { renderPrompt } from "@ngriffin_uk/polychat-ai-prompts";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  discoverResearchPlanSchema,
  type DiscoverInterestProfile,
  type DiscoverResearchPlan,
} from "@ngriffin_uk/polychat-schemas";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { discoverTopicKey } from "~/modules/discover/domain/edition";
import { generateSystemObject } from "~/modules/models/application/system-object";

import { readDiscoverInterestProfile } from "./interests";

const logger = getLogger({ prefix: "discover/research-plan" });

interface ResearchPlanInput {
  topics: readonly string[];
  location: string | null;
}

function describePlanMaterial(
  { topics, location }: ResearchPlanInput,
  interests: DiscoverInterestProfile["interests"],
): string {
  const evidence = new Map(
    interests.map((interest) => [discoverTopicKey(interest.topic), interest.evidence.join("; ")]),
  );

  return [
    `They are in ${location ?? "an unknown place"}.`,
    "## Topics",
    ...topics.map((topic) => {
      const seen = evidence.get(discoverTopicKey(topic));

      return seen ? `- ${topic} (seen in: ${seen})` : `- ${topic}`;
    }),
  ].join("\n");
}

export async function planDiscoverResearch(
  context: ServiceContext,
  input: ResearchPlanInput,
): Promise<DiscoverResearchPlan["topics"]> {
  const unplanned = input.topics.map((topic) => ({ topic, subject: topic, searches: [topic] }));

  if (unplanned.length === 0) {
    return [];
  }

  try {
    const profile = await readDiscoverInterestProfile(context, context.requireUser().id);
    const plan = await generateSystemObject(context, {
      role: "retrieval",
      name: "discover_research_plan",
      requiresReasoning: false,
      schema: discoverResearchPlanSchema,
      system: renderPrompt("discover/research-plan"),
      material: describePlanMaterial(input, profile?.interests ?? []),
    });
    const planned = new Map(plan.topics.map((entry) => [discoverTopicKey(entry.topic), entry]));

    return unplanned.map((entry) => {
      const found = planned.get(discoverTopicKey(entry.topic));

      return found ? { ...found, topic: entry.topic } : entry;
    });
  } catch (error) {
    logger.warn("Discover research could not be planned, searching the topics as written", {
      error_message: getErrorMessage(error),
    });

    return unplanned;
  }
}
