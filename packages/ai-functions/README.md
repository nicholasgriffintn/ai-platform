# @ngriffin_uk/polychat-ai-functions

Task-shaped AI functions over a `ProviderRuntime`: text generation and structured output, plus `list`, `extract`, `classify`, `score`, `summarise`, and `is`, calibrated decisions through `decide`, provider-neutral reranking, media generation and transcription, and search, research, and guard retrieval. Hosts call these instead of building provider requests by hand.

```ts
import { createAiFunctions } from "@ngriffin_uk/polychat-ai-functions";

const ai = createAiFunctions(providerRuntime);

const title = await ai.generateText({
  prompt: "Name this thread",
  model: "claude-haiku-4-5",
  env,
});
const labels = await ai.classify({
  input: text,
  labels: ["bug", "feature"],
  env,
});
const { object } = await ai.generateObject({ prompt, schema, env });
const image = await ai.image({ prompt: "a parrot on a perch", env, user });
```

`complete` returns the text alongside the provider's `id`, `logId`, `citations` and `usage` when it reports them, plus the `raw` response. `generateObject` requests a JSON schema response, asks for strict mode only when every property is required, and validates the parsed result against the Zod schema.

`defineFunctions` turns a map of `{ name: { input shape, output shape } }` into typed callables backed by `generateObject`. `template` gives a tagged template that renders into `generateText`. Media functions route to the provider named on the request, then to the host default for that category.

## Extractions

`extractFields` sends a state, optional images and a map of typed fields to the account's extraction model (Workers AI Clairic when the `extraction` system role resolves one) and returns answers typed by field name. `tryExtractFields` returns `null` when no extraction model is available. Let code do multi-step arithmetic on the values rather than asking the model for it.

## Decisions

`decide` sends a state and a map of typed questions to the account's decision model (Jev, then Workers AI Clef Flash or Clef, then OpenAI GPT-6 Luna when `getAuxiliaryDecisionModel` resolves one) and returns answers typed by question id. `tryDecide` returns `null` instead of throwing when no decision model is available, which is how hot paths gate work without depending on provider availability. `choice`, `score` and `noul` build questions.

Pin Clef explicitly with `provider: "workers-ai"` and `model: "@cf/cloudflare/clef"`, or select `@cf/cloudflare/clef-flash` for latency-sensitive decisions. Workers AI runs on the user's own configuration or the host's platform access, and uses the same text and structured-state questions as Jev. Embedded images and video are not exposed by this decision contract.

Pass a catalogue decision model ID without `provider` to resolve its provider automatically. The Decide tool exposes these models in its **Decision model** selector; choose **Automatic** to retain the account's default selection. Enter **Questions** as a JSON object and **State** as plain text, a JSON object or a JSON array. The form parses structured inputs before submission and flags invalid JSON beside the field.

`defineDecisionPolicy` gives repeated hot-path judgements a stable key, versioned questions and a deterministic evaluator. `evaluateDecisionPolicy` applies a valid recommendation and returns a receipt without copying the state, questions or provider errors into it. Missing, failed or invalid decisions retain the caller's fallback. A policy result is evidence for its caller and never grants tool or data authority.

```ts
import { choice, noul } from "@ngriffin_uk/polychat-ai-functions";

const result = await ai.decide({
  env,
  user,
  state: { message },
  questions: {
    urgent: noul("Does `message` convey urgency?"),
    team: choice("Which team should handle `message`?", ["billing", "technical", "sales"]),
  },
});

result.answers.urgent.noul; // 0.97
result.answers.team.choice; // "billing"
```

`classify`, `score` and `is` use the decision model when one resolves and fall back to `generateObject` on the chat model otherwise, so callers get calibrated probabilities when a decision provider is configured.

## Reranking

`rerank` orders typed documents against a query through the first-class reranking capability. By default the host selects the first accessible model in the reranking lineup; callers may pin an accessible reranking `model` and `provider`. The caller supplies `toText` to create the provider input, and results retain each original document and index alongside its relevance score.

```ts
const ranking = await ai.rerank({
  env,
  user,
  query: "parrots",
  documents: candidates,
  toText: (candidate) => `${candidate.title}\n${candidate.content}`,
});

const rankedCandidates = ranking.results.map(({ document }) => document);
```

Provider-specific tuning stays out of retrieval callers. To choose a different registered reranker, pass its catalogue reference through the same Interface:

```ts
const ranking = await ai.rerank({
  env,
  user,
  model: "rerank-v4.0-pro",
  provider: "cohere",
  query,
  documents: candidates,
  toText,
});
```

`tryRerank` returns `null` when no reranking model is available. It does not hide provider failures or choose how reranking combines with an existing retrieval order; callers own that baseline and fallback policy.
