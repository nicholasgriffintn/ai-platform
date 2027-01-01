import {
  decisionMediaModalities,
  decisionResponseSchema,
  type DecisionAssets,
  type DecisionMedia,
  type DecisionQuestions,
  type DecisionResponse,
  type DecisionState,
} from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

export function readDecisionTokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

export function normaliseDecisionResponse(
  raw: unknown,
  provider: string,
  requestedModel: string,
): DecisionResponse {
  const payload = isRecord(raw) ? raw : {};
  const usage = isRecord(payload.usage) ? payload.usage : {};
  const parsed = decisionResponseSchema.safeParse({
    provider,
    model: typeof payload.model === "string" && payload.model ? payload.model : requestedModel,
    answers: payload.answers,
    usage: {
      input_tokens: readDecisionTokenCount(usage.input_tokens),
      output_tokens: readDecisionTokenCount(usage.output_tokens),
    },
  });

  if (!parsed.success) {
    throw new AssistantError(
      `${provider} returned an unexpected decision payload`,
      ErrorType.PROVIDER_ERROR,
      502,
    );
  }

  return parsed.data;
}

export function assertTextOnlyDecisionRequest(
  media: DecisionMedia & { assets?: DecisionAssets },
  provider: string,
): void {
  const modalities = decisionMediaModalities(media);

  if (modalities.length > 0 || Object.keys(media.assets ?? {}).length > 0) {
    const judged = [...modalities, ...(media.assets ? ["image assets"] : [])];

    throw new AssistantError(
      `${provider} decisions only judge text, not ${judged.join(" or ")}`,
      ErrorType.PARAMS_ERROR,
      400,
    );
  }
}

export function assertNoBoxQuestions(questions: DecisionQuestions, provider: string): void {
  if (Object.values(questions).some((question) => question.type === "box")) {
    throw new AssistantError(
      `${provider} decisions do not support box questions`,
      ErrorType.PARAMS_ERROR,
      400,
    );
  }
}

export function assertNoLongContext(request: { longContext?: boolean }, provider: string): void {
  if (request.longContext) {
    throw new AssistantError(
      `${provider} decisions do not support long context`,
      ErrorType.PARAMS_ERROR,
      400,
    );
  }
}

function collectDecisionStrings(value: unknown, into: string[]): void {
  if (typeof value === "string") {
    into.push(value);

    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectDecisionStrings(item, into);
    }

    return;
  }

  if (isRecord(value)) {
    for (const entry of Object.values(value)) {
      collectDecisionStrings(entry, into);
    }
  }
}

export function assertDecisionAssetsReferenced(
  state: DecisionState,
  questions: DecisionQuestions,
  assets: DecisionAssets,
  provider: string,
): void {
  const references = Object.keys(assets);

  if (references.length === 0) {
    return;
  }

  const strings: string[] = [];

  collectDecisionStrings(state, strings);

  for (const question of Object.values(questions)) {
    collectDecisionStrings(question, strings);
  }

  const unreferenced = references.filter(
    (reference) => !strings.some((value) => value.includes(reference)),
  );

  if (unreferenced.length > 0) {
    throw new AssistantError(
      `${provider} assets must be referenced in the state or questions: ${unreferenced.join(", ")}`,
      ErrorType.PARAMS_ERROR,
      400,
    );
  }
}

function readUpstreamErrorMessage(responseJson: unknown): string | undefined {
  if (!isRecord(responseJson)) {
    return undefined;
  }

  const detail = responseJson.detail;

  if (typeof detail === "string") {
    return detail;
  }

  if (isRecord(detail) && typeof detail.message === "string") {
    return detail.message;
  }

  if (Array.isArray(detail)) {
    const first = detail.find((entry) => isRecord(entry) && typeof entry.msg === "string");

    if (isRecord(first) && typeof first.msg === "string") {
      return first.msg;
    }
  }

  return typeof responseJson.message === "string" ? responseJson.message : undefined;
}

export function normaliseSystemOneError(error: unknown, provider: string): unknown {
  if (!(error instanceof AssistantError)) {
    return error;
  }

  const responseJson = error.context?.responseJson;

  if (error.statusCode === 422) {
    return new AssistantError(
      readUpstreamErrorMessage(responseJson) ??
        `${provider} rejected the decision request as invalid`,
      ErrorType.PARAMS_ERROR,
      400,
      error.context,
    );
  }

  if (error.statusCode === 400 && JSON.stringify(responseJson).includes("max_tokens_exceeded")) {
    return new AssistantError(
      readUpstreamErrorMessage(responseJson) ??
        `${provider} decision request exceeded the model context length`,
      ErrorType.CONTEXT_WINDOW_EXCEEDED,
      400,
      error.context,
    );
  }

  return error;
}
