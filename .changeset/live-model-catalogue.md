---
"@assistant/api": minor
"@assistant/app": minor
"@assistant/mobile": minor
"@assistant/desktop": minor
"@ngriffin_uk/polychat-ai-models": minor
"@ngriffin_uk/polychat-ai-providers": minor
"@ngriffin_uk/polychat-library-model-catalogue": minor
"@ngriffin_uk/polychat-schemas": minor
---

New models, price changes and retirements now reach Polychat soon after models.dev lists them, without waiting for a release. Models that models.dev no longer lists are no longer offered. Cached input, cache write and long-context prices follow the published rates.

Package users: catalogue lookups such as `getModels` and `getModelConfigById` are now asynchronous, so `await` them. Call `configureModelCatalogue` with a function that returns the catalogue you want to use. Without it, lookups cover only the models bundled with Polychat. The catalogue package exports `buildModelCatalogue` and `parseModelsDevCatalogue` in place of the stored data, and no longer has `/resolved`, `/schema` or `/files` entry points.
