import { toCostPer1k, type ModelEnricher } from "@ngriffin_uk/polychat-library-model-catalogue";
import {
  modelModalitySchema,
  type ModelConfigItem,
  type ModelModality,
} from "@ngriffin_uk/polychat-schemas";
import { omitUndefinedProperties, slugify } from "@ngriffin_uk/polychat-utility-core";
import { readNumberField } from "@ngriffin_uk/polychat-utility-server/record-fields";

import { deriveArtificialAnalysisScores } from "./scoring";
import type { ArtificialAnalysisModelRecord, ArtificialAnalysisScores } from "./types";

type MediaScore = NonNullable<
  NonNullable<ModelConfigItem["artificialAnalysis"]>["mediaScores"]
>[number];

const AUDIO_BENCHMARKS = [
  { key: "bbaScore", field: "bba_score", label: "Big Bench Audio" },
  { key: "fdbScore", field: "fdb_score", label: "Full Duplex Bench" },
  { key: "tauVoiceScore", field: "tau_voice_score", label: "Tau Voice" },
  { key: "aaWerIndex", field: "aa_wer_index", label: "Word Error Rate", lowerIsBetter: true },
] as const;

function toLookupKey(value: unknown): string {
  return typeof value === "string" ? slugify(value.replace(/\([^)]*\)/g, "")) : "";
}

function indexRecords(
  records: readonly ArtificialAnalysisModelRecord[],
): Map<string, ArtificialAnalysisModelRecord> {
  const index = new Map<string, ArtificialAnalysisModelRecord>();
  const identifiersByPriority = [
    (record: ArtificialAnalysisModelRecord) => [
      record.slug,
      record.evaluations.artificial_analysis_source_id,
      record.id,
    ],
    (record: ArtificialAnalysisModelRecord) => [record.name],
  ];

  for (const identifiers of identifiersByPriority) {
    for (const record of records) {
      for (const key of identifiers(record).map(toLookupKey)) {
        if (key && !index.has(key)) {
          index.set(key, record);
        }
      }
    }
  }

  return index;
}

function findRecord(
  index: ReadonlyMap<string, ArtificialAnalysisModelRecord>,
  model: ModelConfigItem,
): ArtificialAnalysisModelRecord | undefined {
  return [model.matchingModel, model.matchingModel.split("/").at(-1), model.name]
    .map((value) => index.get(toLookupKey(value)))
    .find((record) => record !== undefined);
}

function readMediaScores({ evaluations }: ArtificialAnalysisModelRecord): MediaScore[] {
  const arenaElo = readNumberField(evaluations, "arena_elo");
  const modelType = evaluations.artificial_analysis_model_type;
  const label = evaluations.artificial_analysis_model_type_label;
  const arena: MediaScore[] =
    arenaElo === undefined
      ? []
      : [
          {
            key: `${typeof modelType === "string" ? modelType : "arena"}Elo`,
            label: typeof label === "string" ? label : "Arena Elo",
            value: arenaElo,
            min: 800,
            max: 1400,
            confidenceInterval95: readNumberField(evaluations, "arena_ci_95"),
          },
        ];

  return [
    ...arena,
    ...AUDIO_BENCHMARKS.flatMap(({ field, ...benchmark }) => {
      const value = readNumberField(evaluations, field);

      return value === undefined ? [] : [{ ...benchmark, value, min: 0, max: 1 }];
    }),
  ];
}

function rankSpeed({
  outputSpeed,
  firstTokenLatency,
}: ArtificialAnalysisScores): ModelConfigItem["speed"] {
  const output = outputSpeed ?? firstTokenLatency;
  const latency = firstTokenLatency ?? outputSpeed;

  if (output === undefined || latency === undefined) {
    return undefined;
  }

  const average = (output * 2 + latency) / 3;

  return ([1, 2, 3, 4, 5] as const).find((rank) => rank === Math.round(average));
}

function enrichModel(
  model: ModelConfigItem,
  record: ArtificialAnalysisModelRecord,
): Partial<ModelConfigItem> {
  const { strengths, scores } = deriveArtificialAnalysisScores(record);
  const mediaScores = readMediaScores(record);
  const knownStrengths = strengths.flatMap((strength): ModelModality[] => {
    const parsed = modelModalitySchema.safeParse(strength);

    return parsed.success ? [parsed.data] : [];
  });

  return omitUndefinedProperties<Partial<ModelConfigItem>>({
    artificialAnalysis: {
      intelligenceIndex: record.intelligence_index ?? null,
      codingIndex: record.coding_index ?? null,
      agenticIndex: record.agentic_index ?? null,
      intelligenceIndexVersion: record.intelligence_index_version ?? null,
      ...(mediaScores.length > 0 ? { mediaScores } : {}),
    },
    strengths: [...new Set([...(model.strengths ?? []), ...knownStrengths])],
    speed: rankSpeed(scores),
    costPer1kInputTokens: model.costPer1kInputTokens ?? toCostPer1k(record.price_1m_input_tokens),
    costPer1kOutputTokens:
      model.costPer1kOutputTokens ?? toCostPer1k(record.price_1m_output_tokens),
  });
}

export function createArtificialAnalysisEnricher(
  records: readonly ArtificialAnalysisModelRecord[],
): ModelEnricher {
  const index = indexRecords(records);

  return (model) => {
    const record = findRecord(index, model);

    return record ? enrichModel(model, record) : {};
  };
}
