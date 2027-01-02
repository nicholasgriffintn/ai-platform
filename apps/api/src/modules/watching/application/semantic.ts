import { fetchTmdbTitle } from "@ngriffin_uk/polychat-ai-integrations";
import { chunkArray } from "@ngriffin_uk/polychat-utility-core";
import { mapWithConcurrency } from "@ngriffin_uk/polychat-utility-server/async";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { MULTILINGUAL_EMBEDDING_MODEL } from "~/config/storage";
import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { embedTexts } from "~/infrastructure/providers/capabilities/embedding";
import { assertPlanEntitlement } from "~/middleware/requirePlan";
import { listRecentEntries } from "~/modules/watching/domain/shelf";
import {
  blendTaste,
  interleaveMatches,
  isWorthRecommending,
  selectTasteAnchors,
  selectTasteEntries,
  tasteWeight,
  type TasteVector,
} from "~/modules/watching/domain/taste";
import {
  parseTitleId,
  type MediaType,
  type TitleRef,
  type TitleSummary,
} from "~/modules/watching/domain/titles";

import { requireTmdbToken, SCORED_TITLE_LIMIT, withScores } from "./catalogue";
import { readShelfContent } from "./shelf-store";

const HYDRATE_CONCURRENCY = 6;
const VECTOR_QUERY_LIMIT = 50;
const TASTE_SAMPLE = 120;
const TASTE_ANCHORS = 10;
const SAME_FRANCHISE_SCORE = 0.62;
const CANDIDATE_LIMIT = 48;
const VECTOR_ID_CHUNK = 20;

function requireVectors(context: ServiceContext) {
  const vectors = context.env.WATCHING_VECTORS;

  if (!vectors) {
    throw new AssistantError(
      "The title index is not configured",
      ErrorType.CONFIGURATION_ERROR,
      503,
    );
  }

  return vectors;
}

async function embedQuery(context: ServiceContext, text: string): Promise<number[]> {
  const [vector] = await embedTexts({
    env: context.env,
    user: context.requireUser(),
    model: MULTILINGUAL_EMBEDDING_MODEL,
    input: [text],
  });

  if (!vector) {
    throw new AssistantError("Could not embed that search", ErrorType.EXTERNAL_API_ERROR, 502);
  }

  return vector;
}

async function hydrate(
  context: ServiceContext,
  refs: readonly TitleRef[],
): Promise<TitleSummary[]> {
  const token = requireTmdbToken(context);
  const titles = await mapWithConcurrency(refs, HYDRATE_CONCURRENCY, (ref) =>
    fetchTmdbTitle(token, ref).catch(() => null),
  );

  return withScores(
    context,
    titles.flatMap((title) =>
      title
        ? [
            {
              id: title.id,
              title: title.title,
              year: title.year,
              mediaType: title.mediaType,
              overview: title.overview,
              tmdbScore: title.tmdbScore,
            },
          ]
        : [],
    ),
  );
}

export async function searchByMeaning(
  context: ServiceContext,
  input: { query: string; mediaType?: MediaType; limit: number },
) {
  assertPlanEntitlement(context.requireUser(), "pro");

  const matches = await requireVectors(context).query(await embedQuery(context, input.query), {
    topK: VECTOR_QUERY_LIMIT,
    returnValues: true,
  });
  const refs = matches.matches
    .flatMap((match) => parseTitleId(match.id) ?? [])
    .filter((ref) => !input.mediaType || ref.mediaType === input.mediaType)
    .slice(0, input.limit);

  return hydrate(context, refs);
}

async function readTasteVectors(context: ServiceContext) {
  const vectors = requireVectors(context);
  const entries = listRecentEntries(await readShelfContent(context));
  const sample = selectTasteEntries(entries, TASTE_SAMPLE);
  const found = await Promise.all(
    chunkArray(sample, VECTOR_ID_CHUNK).map((chunk) =>
      vectors.getByIds(chunk.map((entry) => entry.titleId)),
    ),
  );
  const weights = new Map(sample.map((entry) => [entry.titleId, tasteWeight(entry)]));
  const tasteVectors: TasteVector[] = found
    .flat()
    .flatMap((vector) =>
      Array.isArray(vector.values)
        ? [{ id: vector.id, values: vector.values, weight: weights.get(vector.id) ?? 0 }]
        : [],
    );

  const byId = new Map(tasteVectors.map((vector) => [vector.id, vector]));
  const anchors = selectTasteAnchors(sample, TASTE_ANCHORS).flatMap(
    (entry) => byId.get(entry.titleId) ?? [],
  );

  return { entries, tasteVectors, anchors };
}

async function queryNeighbours(context: ServiceContext, vector: readonly number[]) {
  const { matches } = await requireVectors(context).query([...vector], {
    topK: VECTOR_QUERY_LIMIT,
    returnValues: true,
  });

  return matches.filter((match) => match.score < SAME_FRANCHISE_SCORE).map((match) => match.id);
}

export async function recommendFromTaste(context: ServiceContext, limit: number) {
  const { entries, tasteVectors, anchors } = await readTasteVectors(context);

  if (tasteVectors.length === 0) {
    return [];
  }

  const seen = new Set(entries.map((entry) => entry.titleId));
  const neighbours = await Promise.all(
    [...anchors.map((anchor) => anchor.values), blendTaste(tasteVectors)].map((vector) =>
      queryNeighbours(context, vector),
    ),
  );
  const refs = interleaveMatches(neighbours, seen)
    .flatMap((id) => parseTitleId(id) ?? [])
    .slice(0, CANDIDATE_LIMIT);
  const kept: TitleSummary[] = [];

  for (const batch of chunkArray(refs, SCORED_TITLE_LIMIT)) {
    kept.push(...(await hydrate(context, batch)).filter(isWorthRecommending));

    if (kept.length >= limit) {
      break;
    }
  }

  return kept.slice(0, limit);
}
