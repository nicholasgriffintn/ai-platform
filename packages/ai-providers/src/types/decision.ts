import type {
  DecisionAssets,
  DecisionMedia,
  DecisionQuestions,
  DecisionResponse,
  DecisionState,
} from "@ngriffin_uk/polychat-schemas";

export interface DecisionRequest extends DecisionMedia {
  state: DecisionState;
  questions: DecisionQuestions;
  model?: string;
  completion_id?: string;
  conversationId?: string;
  assets?: DecisionAssets;
  longContext?: boolean;
}

export interface DecisionProvider {
  readonly name: string;
  decide(request: DecisionRequest): Promise<DecisionResponse>;
}
