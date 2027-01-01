# @ngriffin_uk/polychat-library-model-catalogue

Turns the [models.dev](https://models.dev/) list into Polychat model configs. The package holds our rules, provider definitions and own models. It does no fetching or caching.

```ts
import {
  buildModelCatalogue,
  MODELS_DEV_API_URL,
  parseModelsDevCatalogue,
} from "@ngriffin_uk/polychat-library-model-catalogue";

const response = await fetch(MODELS_DEV_API_URL);
const models = buildModelCatalogue(parseModelsDevCatalogue(await response.json()));
```

`buildModelCatalogue({})` returns only our own models, without upstream data. Pass `idOwners` from an earlier build, read with `readModelIdOwners`, to keep public IDs with the same provider. Pass `enrich` to add values such as benchmark scores.

See `references/operations/model-catalogue.md` in the setup skill for how to correct or add a model.
