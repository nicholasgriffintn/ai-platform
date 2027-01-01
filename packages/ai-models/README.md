# @ngriffin_uk/polychat-ai-models

Model selection and policy on top of the catalogue: lookups by id, capability and modality, tier and lineup resolution, credential authority, reasoning and verbosity rules, and response defaults. Hosts import from here rather than keeping their own model tables.

```ts
import {
  configureModelCatalogue,
  getModelConfigById,
  getModels,
  getModelsByCapability,
  resolveDefaultChatModel,
  resolveTierModel,
} from "@ngriffin_uk/polychat-ai-models";

configureModelCatalogue(loadCatalogue);

const models = await getModels();
const model = await getModelConfigById("claude-sonnet-5");
const vision = await getModelsByCapability("vision");
const tierModel = resolveTierModel(models, account, "balanced");
const fallback = resolveDefaultChatModel(models, account);
```

Pass `configureModelCatalogue` a function that returns the catalogue built by `@ngriffin_uk/polychat-library-model-catalogue`. Every lookup calls it, so cache the result and return the same object until it changes. Without it, lookups cover only the models bundled with that package.

`resolvePolicyModel` and `getExecutableModelsForAccount` answer what an account may run given its plan and stored credentials. `shouldEnableProviderThinking`, `resolveReasoningModel`, and `shouldSendProviderVerbosity` encode per-provider reasoning behaviour so providers do not carry those rules themselves. `applyModelResponseDefaults` fills request defaults from the catalogue entry.
