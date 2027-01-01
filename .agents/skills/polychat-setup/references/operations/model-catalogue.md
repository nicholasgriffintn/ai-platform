# Maintain the model catalogue

New models appear on their own. The API reads [models.dev](https://models.dev/) every 15 minutes, applies our global rules and provider definitions, and keeps the result in the `CACHE` KV namespace. Edit the repository only when upstream is wrong, silent or missing a model.

## Correct or add a model

Work in `packages/library-model-catalogue/src/`, and use the broadest layer that fits:

- **Global rules:** `rules.ts` holds behaviour that follows from a model's identity or capabilities on every provider, such as Claude's thinking API.
- **Provider rules:** `rules` in `providers/<provider>.json` apply values to every upstream ID matching a pattern, so new models inherit hosted tools and service tiers.
- **Overrides:** `overrides` corrects one upstream ID. Set `matchingModel` to publish an upstream model under a local ID. An entry also keeps a dated snapshot that would otherwise be dropped.
- **Own models:** `models` lists what models.dev does not cover. An own model replaces an upstream one with the same ID.

Use `upstream` when our provider ID differs from theirs, `include` and `exclude` to narrow the list, and `defaults` for values upstream leaves out. Add a new provider file to `providers/index.ts`. Its order decides which provider first claims a shared public ID, so append rather than reorder.

Later layers win, except that `reasoningConfig` merges one level deep. Definitions are validated when the module loads, so any catalogue test catches a bad file.

## How it is served

- **Selection:** deprecated models are dropped, and dated snapshots give way to their undated model.
- **Reads:** each isolate holds the catalogue in memory and checks a small version key every five minutes. Requests never wait for models.dev once a catalogue is stored.
- **Failure:** a failed fetch, or a list less than half its previous size, keeps the last good catalogue. Before the first successful fetch, only our own models are served.
- **Public IDs:** the stored catalogue remembers which provider owns each ID, so a new listing elsewhere cannot take it over.
- **Definition changes:** a deploy with changed definitions rebuilds in the background on the next read. Changes to global rules arrive with the daily rebuild. Delete the `model-catalogue` key to rebuild at once.
- **Artificial Analysis:** scores are ingested daily when `ARTIFICIAL_ANALYSIS_API_KEY` is set, and join the catalogue at the next rebuild.

`@ngriffin_uk/polychat-ai-models` answers catalogue queries. `apps/api/src/modules/models/application/resolve.ts` layers machine models, training deployments and per-account access on top. Catalogue values never grant platform or BYOK execution authority.

## Keep browser search lightweight

Search the browser catalogue without importing the WebLLM inference engine. `packages/library-react/src/lib/web-llm-catalogue.json` contains model IDs and URLs from the installed WebLLM package; refresh it after upgrading that dependency and verify it before shipping:

```sh
node scripts/refresh-web-llm-catalogue.mjs
node scripts/refresh-web-llm-catalogue.mjs --check
```

Both commands read the installed package locally. Keep engine loading behind browser-model selection; opening or searching the picker must not initialise it.

Serialise browser engine loading, generation and unloading through `WebLLMService`. Reuse an already loaded model and wait for active generation before switching models. Supply the current conversation history with every request; do not retain shared chat history in the engine service.

## Preserve model selection context

Use the location tabs to browse and the search field to search all available locations. Show Auto in the category rail and label search results with their location; specialised live and text-only pickers retain their supported scope. Let the picker wrapper own outer spacing around Auto.

Persist the last explicit model choice in the account's `last_model_selection` setting, including its location. Treat it as a shortcut, not execution authority: unavailable choices remain visible but disabled, and current catalogue eligibility wins. Signed-out choices last only for the mounted picker; account choices refresh when opening it, use the last completed settings write, and report sync failures without undoing the current selection.
