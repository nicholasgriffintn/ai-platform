# @ngriffin_uk/polychat-ai-providers

## 0.13.0

### Minor Changes

- 8363b54: Added Cloudflare AI Gateway as a model provider. Set CLOUDFLARE_API_TOKEN to a gateway token from your Cloudflare dashboard, together with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_GATEWAY_ID, and the gateway's models appear in the catalogue with their provider-prefixed IDs.

  Requests go through the gateway's OpenAI-compatible universal endpoint, authenticated with the cf-aig-authorization header. Upstream provider credentials are resolved by the gateway itself from its stored credentials or Unified Billing, so no per-provider API keys are needed on this side. Gateway features such as caching, rate limiting and logging apply to every request.

- ac7e99c: Added 23 new model providers. SambaNova, SiliconFlow, Novita AI, DigitalOcean, Crusoe, Scaleway, Modal, Venice AI, Phala, OCI Generative AI, Vultr, Tinfoil, NEAR AI, Poe, Eden AI, Helicone, IO.NET and Boundless are available as OpenAI-compatible providers — set their API key and their models appear in the catalogue. Databricks and Snowflake Cortex connect through your workspace host or account identifier alongside the API token. GitLab Duo, IBM watsonx.ai and SAP AI Core are supported with their own sign-in flows: a GitLab token, an IBM Cloud API key with project ID, or an SAP AI Core service key with deployment ID.

  OpenAI-compatible provider endpoints can now include environment placeholders in their base URL, so providers whose address depends on your workspace (Databricks, Snowflake) work without code changes. OCI Generative AI defaults to the Chicago region and accepts a base URL override for other regions.

  The desktop app can also use Atomic Chat as a local model runtime alongside Ollama, LM Studio and llama.cpp — add it in runtime settings and its locally served models appear in the model picker. LM Studio was already supported as a local runtime.

- ac7e99c: Tool calls now work in non-streaming replies from OpenRouter, Vercel AI Gateway, Fireworks, DeepInfra, GitHub Copilot, Azure OpenAI and the other OpenAI-compatible providers that previously reported an empty response. Vercel AI Gateway, Requesty, Inference.net, Morph and OpenCode use their current API addresses.

  Amazon Bedrock models can now call tools and use the results in the rest of the conversation. Kimi for Coding and Thinking Machines models now receive messages and tools in the format they expect, so multi-step tool use works with both.

  For package users, `formatMessages` and `formatTextGenerationPrompt` take the chat provider instead of its name, and `formatProviderResponse(provider, data, options)` replaces `ResponseFormatter.formatResponse`.

- 8363b54: Providers that need several connection values — Databricks, Snowflake Cortex, watsonx, SAP AI Core and Cloudflare AI Gateway — can now be configured end to end from Profile → Providers. The configuration dialog asks for each required value (workspace URL, account identifier, project ID and so on) alongside the secret, stores everything encrypted, and remembers the non-secret values when you return to edit. Leaving a secret field blank when updating keeps the saved value.

  Provider names in the list now show their proper display labels instead of raw identifiers. Providers configured with a single API key are unchanged, and previously saved keys keep working.

- ac7e99c: Model catalogue and provider implementations updated for the January 2027 provider landscape.

  **Mistral:** Added Mistral Large 4 (1M context, multimodal, reasoning), Mistral Small 4 (unified instruct/reasoning/coding/vision), Mistral 5 Nano and 5 Flash (open-weight, 1M context), Mistral Multimodal Embed (Clipstral), and Mistral Moderation 2. Removed FIM support from the catalogue and the Mistral provider — Codestral was retired December 31, 2026 and the `/v1/fim/completions` endpoint is no longer available. Added prompt caching costs and reasoning effort configurations.

  **OpenAI:** The Responses API is now the default for all text-output OpenAI models. Previously, Chat Completions was the default and the Responses API was opt-in via flags and request conditions. The routing logic is now inverted: models default to the Responses API unless they are explicitly flagged with `requiresChatCompletionsApi` (legacy GPT-4 and o1-family models), produce non-text output (image, audio, realtime — these use dedicated endpoints), or the request sets `use_responses: false`. GPT-6 models keep `requiresResponsesApi` since Chat Completions refuses function calling on them. The redundant `prefersResponsesApiForReasoning` flag and its conditional routing helpers (hosted tool detection, document input detection, function-tools-with-reasoning detection) were removed — all of those features are Responses API features and are now covered by the default. Added GPT-6.3 Astra (audio/video input, persistent reasoning), GPT-6.2 Sol (pro mode replacement for o3-pro), GPT-6.2 Astra, and GPT-Live 1.2. Added long-context pricing thresholds (2x input / 1.5x output above 272K tokens), background completion window pricing tiers, and Ultrafast tier multipliers. Deprecated GPT-Realtime 2 and GPT-Live 1 (retire June 2027) with replacement pointers. Updated GPT Image 2.6 to support SVG and GIF output formats.

  **Anthropic:** Added Claude Opus 5.6, Sonnet 5.6, and Fable 5.2 as featured models. Claude 5.x models now default to adaptive thinking with effort levels (low/medium/high/xhigh/max) and have sampling parameters (temperature, top_p) disabled via model capability flags. The provider now falls back to `tool_choice: "auto"` for Claude 5.5+ models, which reject `"any"` and named-tool choices. Added 30-day data retention requirement flags for Opus 5.6+ and Fable/Mythos models. Deprecated Opus 4.5 (retires January 22, 2027) and Sonnet 4.5 (retired November 30, 2026) with replacement pointers. Added Haiku 5.5 pricing ($0.10/$0.50 per 1M).

  **Google:** Added Gemini 4 family (Carbon, Helium, Live), Nano Banana 3 (layer decomposition, SVG output, segmentation), Gemini Transcribe 1, and Lyria 4. Added computer use and MCP support flags for Gemini 4 and 3.5+ models. Added xhigh thinking level for Gemini 4 models. Deprecated models with auto-routing (Gemini 2.5 Pro/Flash, 3.5 Flash, 3.6/3.7 Flash, 4 Argon, 3.8 Live, 3.5 Transcribe) now show replacement models and deprecation messages. Updated 3.8 Flash pricing (doubled January 1, 2027).

  **Global rules:** Claude 5.x models automatically get adaptive thinking and sampling parameters disabled. GPT-6 models automatically flag as requiring the Responses API. Gemini 4 models flag implicit-only prompt caching. Added strength rules for agents (MCP or computer use capable models). Added Clipstral to embedding detection. Removed the redundant `prefersResponsesApiForReasoning` flag from GPT-6 rules — the Responses API is now the default for all text-output OpenAI models.

  **Upstream schema:** Added support for new models.dev fields: `canonical_model_id`, `type` (chat/embedding/image/realtime/reranking/speech/transcription/video), and `provider.recommended_api`.

- ac7e99c: Messages that begin with a bracket or brace but are not valid JSON keep their text when a conversation is reopened. Goals waiting for you to take over now say so instead of asking for approval, teammate runs start reliably without an existing conversation, and promoting a model alias no longer fails when no approval is needed.

  When you are signed in, models can now use your approximate location, worked out from your network, for questions such as the weather. It is shared with the model provider that handles your request.

  For package users, chat providers now return a typed `ProviderResponse` instead of `any`. Narrow it with `isProviderPayload` or `requireProviderPayload`, or read it with `readProviderText` and `readProviderToolCalls`.

- 22d1394: Cloudflare AI Gateway and Workers AI can now be configured by each user, and Polychat no longer needs either to run.

  **AI Gateway routing is optional.** When the AI binding is configured, chats and other provider requests go through the platform's AI Gateway. Set AI_GATEWAY_TOKEN as well if that gateway requires authentication. Without the binding, providers that previously proxied through the platform's Cloudflare AI Gateway (including Anthropic, OpenAI, Cohere, Google AI Studio, ElevenLabs, Replicate, Ideogram, Mistral, fal, DeepSeek, xAI, Groq, OpenRouter, Parallel and Cerebras) connect directly to the provider's public API using the resolved credentials. Users who configure their own AI Gateway in Profile → Providers (account ID, gateway ID, gateway token) have their requests routed through their own gateway instead, billed to their own Cloudflare account.

  **Breaking: Workers AI and the AI Gateway provider require configuration.** Every Workers AI feature (chat, transcription, speech, Flux live voice, decisions, extraction, reranking, semantic search, file-to-Markdown conversion and drawing repaints), and the cloudflare-ai-gateway provider, resolve access in a fixed order: the user's own configuration from Profile → Providers first, then platform environment variables, then the wrangler AI binding, and finally a clear configuration error. Users who configure Workers AI (account ID and API token) or their own AI Gateway (account ID, gateway ID, gateway token) are billed to their own Cloudflare account. Operators who want platform-provided access can set the equivalent environment variables (CLOUDFLARE_ACCOUNT_ID with CLOUDFLARE_API_KEY for Workers AI; CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_GATEWAY_ID and CLOUDFLARE_API_TOKEN for the AI Gateway provider), or configure the AI binding in wrangler, which enables both as platform configuration. Without any of these, the models are unavailable. Shared background work that belongs to no single user, such as Discover story clustering and the nightly film and TV index, only runs with platform access. The provider id is now consistently workers-ai (workers remains as an alias).

  Single-key providers are unaffected: users configure their API key as before.

  Live voice now shows Workers AI as ready whenever you can reach it, whether through your own configuration, the platform keys or the binding. Bedrock, like other providers, no longer falls back to platform credentials when your own stored key cannot be read. Repainting a drawing now counts as one generated image in your usage. Images, music and video can now be generated through any configured provider that offers a suitable model. Video progress updates and Replicate transcription work again. Mistral transcription no longer needs AI Gateway. The Hacker News tool no longer needs browser rendering. The unused S3VECTORS_AWS_ACCESS_KEY and S3VECTORS_AWS_SECRET_KEY variables have been removed; S3 Vectors uses the credentials saved in your profile.

### Patch Changes

- ac7e99c: The Replicate model catalogue picked up eight new models: Seedance 2.6, Nano Banana 3, FLUX 3.1 Image, Kling 4.5 Preview, Lyria 4, FLUX Video Upscale V2, Seedream 4.5 and Gemini Transcribe 1. They appear in the generation studio alongside the existing Replicate models, with their full input options.

  Nano Banana Pro now exposes the `allow_fallback_model` option, which lets it fall back to a backup model when Google's API is at capacity instead of failing with a rate limit error.

  Generated media no longer fails early on long video runs: generation polling now waits up to about an hour instead of roughly half an hour, covering 4K and long-form clips. Predictions that Replicate aborts (for example when a deadline is reached before a run starts) are now marked as failed instead of being polled until they time out.

  The data retention note for Replicate models now reflects Replicate's actual policy: prediction inputs and outputs are deleted automatically after about an hour, so generated media should be treated as transient until saved.

- Updated dependencies [8363b54]
- Updated dependencies [ac7e99c]
- Updated dependencies [146f704]
- Updated dependencies [ac7e99c]
- Updated dependencies [ac7e99c]
- Updated dependencies [74e0fdf]
- Updated dependencies [ac7e99c]
  - @ngriffin_uk/polychat-schemas@2.0.0
  - @ngriffin_uk/polychat-ai-models@0.8.0
  - @ngriffin_uk/polychat-ai-telemetry@0.4.6
  - @ngriffin_uk/polychat-library-tools@0.5.1
  - @ngriffin_uk/polychat-utility-server@0.9.1

## 0.12.0

### Minor Changes

- 05e0052: New models, price changes and retirements now reach Polychat soon after models.dev lists them, without waiting for a release. Models that models.dev no longer lists are no longer offered. Cached input, cache write and long-context prices follow the published rates.

  Package users: catalogue lookups such as `getModels` and `getModelConfigById` are now asynchronous, so `await` them. Call `configureModelCatalogue` with a function that returns the catalogue you want to use. Without it, lookups cover only the models bundled with Polychat. The catalogue package exports `buildModelCatalogue` and `parseModelsDevCatalogue` in place of the stored data, and no longer has `/resolved`, `/schema` or `/files` entry points.

### Patch Changes

- Updated dependencies [ea2efe3]
- Updated dependencies [8c14d5e]
- Updated dependencies [05e0052]
  - @ngriffin_uk/polychat-schemas@1.20.0
  - @ngriffin_uk/polychat-ai-models@0.7.0

## 0.11.0

### Minor Changes

- 9d2d8c3: Perplexity's Agent API is now available as a provider. Pick Perplexity Agent in the model picker to chat with Sonar and Perplexity-hosted models, plus Claude, GPT, Gemini and Grok models served through Perplexity, using your Perplexity API key.

### Patch Changes

- 9d2d8c3: Refresh the model list against what providers actually serve. Retired and soon-to-retire models are no longer offered, and each one now explains when it goes and what to use instead. Claude Opus 4.5 is available again, and GPT Image 2.6, Gemini Omni 1.2 Flash, Nano Banana 2.1, Gemini 3.8 Flash TTS, Gemini 3.5 Transcribe and Kimi K3.1 Pro on more providers are now available. Free plans now use free models that OpenRouter still offers.
- b1f2dbc: Any picture model you choose for the Painter now draws covers, Discover artwork and images from tools, not only Workers AI and Replicate models. Choosing GPT Image, Gemini image, Grok Imagine or another provider's image model no longer leaves those pictures blank.
- Updated dependencies [ce24694]
- Updated dependencies [765754a]
- Updated dependencies [d4db04d]
- Updated dependencies [73a3a85]
- Updated dependencies [f6cde2d]
- Updated dependencies [074e50f]
- Updated dependencies [074e50f]
- Updated dependencies [1fcffa3]
- Updated dependencies [301c306]
- Updated dependencies [9d2d8c3]
- Updated dependencies [9d2d8c3]
- Updated dependencies [b52cd0d]
- Updated dependencies [f6cde2d]
- Updated dependencies [57459ac]
  - @ngriffin_uk/polychat-schemas@1.18.0
  - @ngriffin_uk/polychat-library-tools@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.12.0
  - @ngriffin_uk/polychat-utility-server@0.9.0
  - @ngriffin_uk/polychat-ai-models@0.6.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.4
  - @ngriffin_uk/polychat-ai-telemetry@0.4.5

## 0.10.0

### Minor Changes

- 8a4bbaf: Generated images, video and audio now carry a machine-readable provenance mark that stays with the file when you download it. Content Credentials and other marks from the model provider are kept exactly as they arrived, and files without one get a Polychat mark that labels them as AI-generated. Marks are signed on deployments that set `PROVENANCE_SIGNING_KEY`.

  To check a file, look up its SHA-256 at `GET /provenance/{fingerprint}`. The result says how the file was handled, including files recorded without an embedded mark. Signing keys are published at `GET /provenance/keys`.

### Patch Changes

- 9900df9: Provider safety filters now stay on for image and video generation, so they can no longer be turned down in model options.
- b571a91: Nano Banana Pro, SDXL Lightning, MusicGen and Hunyuan Video work again from the Replicate page, and finished predictions show their image, audio player or video. Safety settings we control no longer appear as options you can change.

  Errors are clearer: when a provider rejects a request you see the reason, and a failed run shows its banner straight away.

  Second opinion now picks reviewers from your own model tiers, always on different providers from each other, checks the answer you asked about, and tests it against what your tools actually returned. Tool results, arguments and approval details read as plain labelled text instead of raw JSON, and leaked model control text no longer reaches your replies. Inline images in chat now display, and they stay out of conversation titles.

  Your connected MCP integrations now show as ready when the assistant looks for them, and you can keep chatting after a reply that is waiting on setup.

- 79859ac: Cloudflare is retiring 24 Workers AI models on 20 November 2026, so they now show as deprecated with a suggested replacement. Built-in defaults have moved to DeepSeek V4.1 Flash, GLM 5.3, Gemma 4 26B and Qwen3.8 27B. Workers AI speech now reads Spanish with a Spanish voice and asks you to choose another speech provider for other non-English languages. New Workers AI LoRA deployments can no longer use the Gemma 2B, Gemma 7B or Llama 2 7B bases.
- Updated dependencies [5edfedc]
- Updated dependencies [e0ffb42]
- Updated dependencies [6d1bb6e]
- Updated dependencies [fd91d91]
- Updated dependencies [8fcabd3]
- Updated dependencies [150be98]
- Updated dependencies [8a4bbaf]
- Updated dependencies [5c52117]
- Updated dependencies [d29cc10]
- Updated dependencies [150be98]
- Updated dependencies [7f6655e]
- Updated dependencies [b571a91]
- Updated dependencies [f824dd2]
- Updated dependencies [777a55e]
- Updated dependencies [5a2391a]
- Updated dependencies [e68f76a]
- Updated dependencies [79859ac]
  - @ngriffin_uk/polychat-schemas@1.17.0
  - @ngriffin_uk/polychat-utility-core@0.11.1
  - @ngriffin_uk/polychat-utility-server@0.8.0
  - @ngriffin_uk/polychat-library-tools@0.4.7
  - @ngriffin_uk/polychat-ai-models@0.5.2
  - @ngriffin_uk/polychat-ai-telemetry@0.4.3

## 0.9.2

### Patch Changes

- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
  - @ngriffin_uk/polychat-schemas@1.16.0
  - @ngriffin_uk/polychat-utility-core@0.11.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.3
  - @ngriffin_uk/polychat-library-tools@0.4.6
  - @ngriffin_uk/polychat-utility-server@0.7.1
  - @ngriffin_uk/polychat-ai-telemetry@0.4.2

## 0.9.1

### Patch Changes

- Updated dependencies [80afaf2]
  - @ngriffin_uk/polychat-schemas@1.14.0
  - @ngriffin_uk/polychat-utility-core@0.10.0
  - @ngriffin_uk/polychat-utility-server@0.7.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.2
  - @ngriffin_uk/polychat-ai-telemetry@0.4.1
  - @ngriffin_uk/polychat-library-tools@0.4.5
  - @ngriffin_uk/polychat-ai-models@0.5.1

## 0.9.0

### Minor Changes

- 69adfec: Telemetry now runs on Cloudflare Basin. Server events, metrics and AI generation signals go to a Basin Pipelines stream through the `TELEMETRY_STREAM` binding, and the admin `/metrics` endpoint reads them back with Basin SQL. The Analytics Engine and Beacon sinks are gone, along with their exports and settings.

  Every row records the environment and app it came from (`api`, `web`, `desktop` or `ios`), with typed columns for identity, session, path, country, AI usage and flag exposures, and anything else under `properties`. Filter `/metrics` with `environment` and `app`.

  Web, desktop and iOS send product analytics, including page and screen views, to the API in small batches, without a third-party script. The API stores them under the caller's session identity.

  Flags have one interface on both sides. The API resolves Flagship and code rules through `library-flags`, and clients resolve the same assignments with `useFlag(key, defaultValue)`, backed by the new `createBootstrapProvider` and `GET /flags/bootstrap`.

  ```ts
  const tone = useFlag("chat-tone", "control");
  ```

### Patch Changes

- Updated dependencies [69adfec]
  - @ngriffin_uk/polychat-ai-telemetry@0.4.0
  - @ngriffin_uk/polychat-schemas@1.13.0

## 0.8.0

### Minor Changes

- 54bf2d3: Routines and teammates now run on your model choices instead of a built-in default model. Discover's morning and evening editions use your Writing choice, and every other routine, delegation, wake and channel reply from a teammate without its own model uses the new Teammates and routines choice. Both start on Workers AI models and can be changed in Model choices.

  Live voice hands harder questions to your Live voice hand-offs choice, or the best value OpenAI model you can use when you have not chosen one. Code completion, next edit and apply edit work the same way when left unchosen. A Shieldstral endpoint without `SHIELDSTRAL_MODEL` uses the one model it serves.

  Polychat no longer picks a default model anywhere on your behalf. An empty model picker means your chosen tier, and browser use runs on the conversation's own OpenAI model.

### Patch Changes

- Updated dependencies [2a427dd]
- Updated dependencies [54bf2d3]
  - @ngriffin_uk/polychat-schemas@1.12.0
  - @ngriffin_uk/polychat-ai-models@0.5.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.1

## 0.7.0

### Minor Changes

- dd3f0e0: Routines and teammates now run on your model choices instead of a built-in default model. Discover's morning and evening editions use your Writing choice, and every other routine, delegation, wake and channel reply from a teammate without its own model uses the new Teammates and routines choice. Both start on Workers AI models and can be changed in Model choices.

  Polychat no longer picks a default model anywhere on your behalf. An empty model picker means your chosen tier, and browser use runs on the conversation's own OpenAI model.

### Patch Changes

- Updated dependencies [36500dd]
- Updated dependencies [dd3f0e0]
  - @ngriffin_uk/polychat-schemas@1.11.0
  - @ngriffin_uk/polychat-ai-models@0.4.0

## 0.6.1

### Patch Changes

- f9945b6: Connected services read properly again. Trakt history loads instead of being blocked, remote MCP servers such as Marquee connect from Polychat's servers, and Discover keeps using the location on your profile when the saved setting is blank, so weather and local headlines return. Discover also reads this week's top Reddit posts on the topics you follow and the day's top DEV articles. A service that answers in a shape Discover cannot read now shows an error rather than "Nothing new". Discover no longer reads NASA's picture of the day, because NASA's service currently returns a placeholder instead of the picture.
- Updated dependencies [f9945b6]
- Updated dependencies [cc332ae]
- Updated dependencies [b85014a]
  - @ngriffin_uk/polychat-utility-core@0.9.1
  - @ngriffin_uk/polychat-schemas@1.10.1

## 0.6.0

### Minor Changes

- 00f22ad: Workers AI Flux is now a realtime transcription provider. It runs Deepgram Flux on Cloudflare, needs no API key, and detects when you have finished speaking, so you can pick it for Live voice and dictation without any setup.

  The model picker in Live now lists only live models from providers that are ready, including the transcription providers (Workers AI, GreenPT, Cartesia, Mistral and ElevenLabs), which were missing before. Leaving Live puts back the chat model you had before.

  Verbatim's live line now streams from realtime transcription and builds as you speak, instead of refreshing every second. Each phrase is still checked word by word by Clef Omni once you pause.

### Patch Changes

- Updated dependencies [0af6a2b]
- Updated dependencies [afe0236]
- Updated dependencies [701256c]
- Updated dependencies [c79e769]
- Updated dependencies [810eff4]
- Updated dependencies [00f22ad]
  - @ngriffin_uk/polychat-schemas@1.10.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.0
  - @ngriffin_uk/polychat-ai-telemetry@0.3.0
  - @ngriffin_uk/polychat-utility-core@0.9.0
  - @ngriffin_uk/polychat-ai-models@0.3.4
  - @ngriffin_uk/polychat-library-tools@0.4.4
  - @ngriffin_uk/polychat-utility-server@0.6.1

## 0.5.2

### Patch Changes

- Updated dependencies [5d70d5d]
- Updated dependencies [8f480ac]
  - @ngriffin_uk/polychat-schemas@1.9.0
  - @ngriffin_uk/polychat-utility-core@0.8.0
  - @ngriffin_uk/polychat-utility-server@0.6.0
  - @ngriffin_uk/polychat-ai-models@0.3.3
  - @ngriffin_uk/polychat-library-tools@0.4.3
  - @ngriffin_uk/polychat-ai-prompts@0.5.1
  - @ngriffin_uk/polychat-ai-telemetry@0.2.5

## 0.5.1

### Patch Changes

- Updated dependencies [ce66ee9]
- Updated dependencies [11dabe3]
- Updated dependencies [ed38a63]
- Updated dependencies [48eb3dc]
- Updated dependencies [ed38a63]
  - @ngriffin_uk/polychat-schemas@1.8.0
  - @ngriffin_uk/polychat-ai-prompts@0.5.0
  - @ngriffin_uk/polychat-utility-server@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.7.0
  - @ngriffin_uk/polychat-ai-models@0.3.2
  - @ngriffin_uk/polychat-ai-telemetry@0.2.4
  - @ngriffin_uk/polychat-library-tools@0.4.2

## 0.5.0

### Minor Changes

- e0ca7c6: Long work is no longer thrown away by arbitrary limits.

  - **Runs finish.** Hosted agents (Pi, OpenCode, Hermes, OpenAI Agents, Bedrock) are no longer stopped after 15 or 60 minutes, and native agents on Polychat Desktop are no longer cut off after 10 minutes. Stopping a run still stops it.
  - **Slow providers and tools get to answer.** Model, OCR, guardrail and reranking requests no longer give up after 30–120 seconds, Composio actions after 20 seconds, Composio file transfers after 15 seconds, or MCP tool calls after 15 seconds. Connecting to an MCP server still times out, so a dead server cannot hold up a chat.
  - **Delegates hand back everything.** A delegate's final answer reaches the parent conversation in full instead of its first 2,000 characters, and delegation goals and progress messages are no longer capped.
  - **Longer messages from other agents.** A2A and MCP callers can send teammates messages over 8,000 characters, and hosted agents receive your whole message and the full instructions rather than their last 100,000 and 12,000 characters.
  - **Drafts are not rejected for being a little long.** Decks, tables, mind maps, flashcards, quizzes, video overviews, notebook guides and memory maintenance no longer fail when a title or line runs past a character limit. Web search answers and memory maintenance are no longer cut short by a fixed output limit.

- 187afde: When a provider says your credits have run out, Polychat stops sending it work and moves on to the next model you have access to. Chats and scheduled routines that use an automatic model tier carry on with the next model in that tier mid-run. Speech renders switch to your next-best voice and finish, rather than failing until the month resets.

  - A model you picked yourself is never swapped. If its provider is out of credit, the error is shown.
  - Episodes, podcasts, video overviews and wind downs restart on the new voice, so one recording never mixes two voices.
  - ElevenLabs, OpenRouter and DeepSeek balances are checked in the background. The provider comes back as soon as your credits reset or you top up.
  - Keys that can't read their own balance, such as an ElevenLabs key limited to text to speech, get another try 15 minutes later. A refused request costs no credits, and if it is still empty your audio carries on with the next voice.
  - Saving a new key for a provider clears its out-of-credits state straight away.

### Patch Changes

- Updated dependencies [187afde]
- Updated dependencies [d2905a6]
- Updated dependencies [0fe409a]
- Updated dependencies [0fe409a]
- Updated dependencies [e0ca7c6]
- Updated dependencies [e0ca7c6]
- Updated dependencies [187afde]
  - @ngriffin_uk/polychat-schemas@1.6.0
  - @ngriffin_uk/polychat-utility-core@0.6.0
  - @ngriffin_uk/polychat-utility-server@0.4.0
  - @ngriffin_uk/polychat-ai-prompts@0.4.1
  - @ngriffin_uk/polychat-ai-telemetry@0.2.3
  - @ngriffin_uk/polychat-library-tools@0.4.1
  - @ngriffin_uk/polychat-ai-models@0.3.1

## 0.4.0

### Minor Changes

- 8b965f6: Polychat now speaks in the best voice your account can reach. Read-aloud, the speech tool, podcasts and video overviews all pick the highest-rated speech model you have access to, ranked by the Artificial Analysis text-to-speech arena. Add an ElevenLabs, Cartesia, Mistral or Amazon Polly key and your audio upgrades on its own.

  - New speech models: ElevenLabs Eleven v4, v4 Turbo, v3, Multilingual v2 and Flash v2.5, Cartesia Sonic 3.6, Mistral Voxtral 3 TTS and Amazon Polly Generative.
  - Audio settings now separate the provider, the model and the voice. Leave the provider on Automatic, or pick one and choose a model and voice from its list.
  - Podcasts use distinct host and guest voices on every provider, and video overviews use a narrator voice.
  - Notebook guides, Studio outputs and podcast scripts now use the medium model tier on your keys rather than the cheapest background model.

- 7accf45: Pull typed values out of text and images with Cloudflare's Clairic.

  - **Extraction models.** Clairic joins the catalogue as the first extraction model. Give it some text, or up to four images, and a list of named fields, and it returns each one as the type you asked for: a span of the text, a number, a date, a duration, a list, or an estimate or forecast with an 80% range. Anything the input does not say comes back empty with a best guess, never made up.
  - **`POST /extractions`.** Send `state`, `fields` and optional `images` and `reference_date`. Every scalar answer carries `confidence` and `p_null`, so you can decide in code which values to trust.
  - **Extract values tool.** Chat, Poly and automations can call `extract_values` to read order numbers, totals and dates from an email or invoice in one fast call, then hand the values to `decide`.
  - **Paperwork.** A new app for receipts, invoices and damage claims. Drop in photos or paste text, and each figure comes back with a confidence, the source highlighted where it was found, a running total and a CSV export.

- 11381a9: Teammates are now people you message, not settings you edit.

  - **Teammate threads.** Opening a teammate opens its own conversation, which carries on between visits. The sidebar lists the teammates you are talking to and your groups, newest activity first, with anyone who needs you at the top. Those conversations no longer also appear in the chat list. The conversation uses the same workspace as any other chat, and its side panel sums up the teammate: what it is doing, its autonomy, and how many routines and connections it has, each a click from Working context.
  - **Groups.** Use "Add a teammate" on a teammate's page to put two to six teammates in one conversation. Use @name, or tap a name in the header, to choose who answers. Every reply shows which teammate wrote it, and messages teammates send back while they work collapse into one "Messages from…" line you can open.
  - **Reactions.** React to a reply from the smiley button, or long-press on iOS. 👍 and 👎 also tell the teammate how it did, and teammates react 👀 to your message when they pick it up instead of replying "On it". A reaction never approves anything.
  - **Receipts.** When a tool sends, books, pays, deletes or changes something, the conversation shows a short receipt such as "Created routine · Friday inbox tidy · every Friday at 09:00", with the full output one click away.
  - **Live with teammates.** Live now works in teammate and group conversations. Start it from the Live button and stop it from the same place; each spoken turn goes to the teammate with its tools, and anything it wants to do still waits for your approval.
  - **Slack and Telegram signals.** Connected channels react 👀 when a message is picked up, show a working status in Slack threads and swap to ⚠️ if the run fails. Choose "Also ✅ when it is done" or "No reactions" when you connect a channel.
  - **More teammates to hire.** New jobs for personal admin, productivity, sales and marketing, operations and engineering, including Inbox tidy, Trip watcher, Morning brief, Meeting prep, Bug reproduction and Expense manager. Each arrives with its own character and offers to set up its routine.
  - **Dry runs.** Run any set-up routine as a dry run. Anything that would send, write, spend or delete returns a draft instead, so you can check a routine before it goes live.
  - **Batch review.** When three or more approvals are waiting, tick the ones you want and approve them together. Each is still approved on its own, exactly as listed.

- 7accf45: Mistral speech now runs on Voxtral 3, with a hosted voice agent for Live.

  - **Transcription.** Mistral transcription uses Voxtral Mini Transcribe 3, and you can pick Voxtral Small Transcribe 3 in Settings for higher accuracy. It detects the spoken language rather than assuming English, and timed transcripts now label who said what.
  - **Custom vocabulary.** Add names, acronyms and jargon under Settings → Audio, one per line, and Mistral transcription, live transcription and the voice agent will listen out for them.
  - **Live transcription.** Mistral live transcription uses Voxtral Mini Transcribe Realtime 3. Notes labels each speaker as they talk, and Live conversations use Mistral's own end-of-turn detection, so a thoughtful pause no longer cuts you off.
  - **Mistral Voice Agent.** Pick Mistral Voice in Live for a hosted Voxtral 3 agent that listens, searches the web when it needs to and answers aloud. It uses your Mistral key or the platform one, and you can interrupt it mid-sentence.
  - **Speech.** Mistral speech uses Voxtral TTS 3 with its new preset voices in over 20 languages. The default is Mary (English, UK). Choose how expressive the delivery is under Settings → Audio.
  - **Your voices.** Save a voice from an MP3 or WAV recording under Settings → Audio and use it for speech. Only you can use your saved voices, and you need to confirm the voice is yours or you have permission. The API offers the same through `/audio/voices`, and `/audio/speech` accepts `expressiveness`.

### Patch Changes

- 06c02dd: Discover is your morning edition from Poly. Open Discover in the Chat sidebar, turn it on, and each morning Poly leaves a brief, painted topic tiles, reading, automations worth setting up and the odd check-in, built from what you've been talking about.

  - Pick any card to open it beside the feed with its own conversation, then tell Discover more, less or never. Follow a topic and it gets a notebook that collects each day's best links.
  - The Perch is a short two-host round-up of each edition, in your podcast show and its private feed.
  - Today's episode is a narrated, illustrated part of a five-day season on your top topic, with chapters, camera moves and a listen-only mode. Save a season as one long listen for your podcast app.
  - Wind down makes a five, ten or twenty minute breathing, body-scan or unwind session for the evening. It starts speaking within seconds, over quiet music made for the session that you can turn off.
  - Today's episode, The Perch and Wind down share one player beside the feed, and keep playing while you read other cards.
  - Connect Readwise, Last.fm, Trakt, Hardcover or Podcast Index, and Discover reads what you're reading, listening to and watching. Notebooks can now keep connected sources up to date.
  - From before cards bring back flashcards you missed, links you saved a while ago and what you were doing a year ago.
  - On Sundays, Your week is a short private recap of what you made, learned and finished.
  - Turn on Tell me when it's ready and Poly lets you know on your phone and connected channels when the edition lands.
  - Settings lists your connected services, each with its own switch for Discover. Oura and Audiobookshelf can now be connected too, and on iPhone Discover can use yesterday's Apple Health summary for the brief.
  - Health, sexuality, religion, politics and money only appear when you follow them or ask. Episodes and their quizzes and flashcards land in a followed topic's notebook, and episodes open in Files with the same player.
  - Audio and video across chat, Files and notebooks now use one player.
  - The product tour now lives at /tour. On iOS, Discover is in the menu and there is a Today widget.
  - Long structured generations no longer give up after 100 seconds, so episodes and other background work finish instead of failing part way.
  - Podcasts and episodes now show their real length and jump to the right place when you scrub or resume.
  - Background work interrupted part way, by a deploy or a crash, now picks up again instead of sitting unfinished.

- Updated dependencies [8b2929f]
- Updated dependencies [8b965f6]
- Updated dependencies [91c7d3d]
- Updated dependencies [7accf45]
- Updated dependencies [911642e]
- Updated dependencies [bf39c94]
- Updated dependencies [b3e3ea2]
- Updated dependencies [1fe4222]
- Updated dependencies [06c02dd]
- Updated dependencies [f4841cd]
- Updated dependencies [6980de8]
- Updated dependencies [abf8eb7]
- Updated dependencies [7b5038c]
- Updated dependencies [80fee8e]
- Updated dependencies [8b965f6]
- Updated dependencies [0a57f73]
- Updated dependencies [11381a9]
- Updated dependencies [91c7d3d]
- Updated dependencies [7b36da1]
- Updated dependencies [80fee8e]
- Updated dependencies [7a9f872]
- Updated dependencies [7accf45]
- Updated dependencies [d7716ff]
  - @ngriffin_uk/polychat-schemas@1.5.0
  - @ngriffin_uk/polychat-utility-core@0.5.0
  - @ngriffin_uk/polychat-ai-models@0.3.0
  - @ngriffin_uk/polychat-library-tools@0.4.0
  - @ngriffin_uk/polychat-utility-server@0.3.0
  - @ngriffin_uk/polychat-ai-prompts@0.4.0
  - @ngriffin_uk/polychat-ai-telemetry@0.2.2

## 0.3.0

### Minor Changes

- 82c133e: Eval suites can run as a provider batch on OpenAI and Anthropic routes, at about half the price, with results within 24 hours. A new `batch` provider category wraps the OpenAI Batch API and Anthropic Message Batches.
- 393652d: Image generation takes a `seed`, picks one when none is given, and reports it with the result, so the model can reuse it when the person asks to tweak an image and keep the composition.
- e820856: MCP tool results keep their PNG, JPEG and WebP images for models that read images, and tool-result images reach every provider as real image input instead of serialised base64 text. MCP server settings offer Inspo as a one-click server for design references.
- 65fbf81: Add the newest live models. Gemini 3.5 Transcribe Live runs transcription sessions (so Notes dictation can use Gemini) and Gemini 3.5 Live Translate runs translation sessions, both through the existing Live API token flow. GPT-Live 1 joins the OpenAI realtime models as a server-brokered WebRTC call with Responses delegation, so the browser never holds a project key.
- 65fbf81: Refresh the realtime providers and Note Taker. Notes dictation now runs on the shared live session with any ready transcription provider and commits OpenAI turns on silence. Gemini Live defaults to Gemini 3.8 Live, OpenAI transcription sends the `languages` field and drops the retired Whisper and GPT-4o models, translation sessions use the dedicated translations endpoints, and proxied transcription sessions settle billing on their measured audio instead of a flat reservation. The proxy audio cap now covers the full session length, Notes lists return excerpts with server-side search, metadata is only described once a note has enough text, and the unused video analysis options are gone.
- e41549c: Keep transcription timings. Providers return segments and words, `/audio/transcribe?timestamps=true` includes them, notes from media quote real `[m:ss]` markers instead of guessing, and recordings play captions and download them as SRT or VTT.

### Patch Changes

- Updated dependencies [82c133e]
- Updated dependencies [005b9f3]
- Updated dependencies [393652d]
- Updated dependencies [e820856]
- Updated dependencies [7bec25b]
- Updated dependencies [65fbf81]
- Updated dependencies [65fbf81]
- Updated dependencies [b97c227]
- Updated dependencies [c965c69]
- Updated dependencies [06e4619]
- Updated dependencies [e41549c]
  - @ngriffin_uk/polychat-utility-core@0.4.0
  - @ngriffin_uk/polychat-schemas@1.4.0
  - @ngriffin_uk/polychat-ai-prompts@0.3.0
  - @ngriffin_uk/polychat-ai-telemetry@0.2.1
  - @ngriffin_uk/polychat-library-tools@0.3.1
  - @ngriffin_uk/polychat-utility-server@0.2.1
  - @ngriffin_uk/polychat-ai-models@0.2.1

## 0.2.1

### Patch Changes

- 6967a07: Host agent harnesses on Polychat's own ports. The agent worker now runs the Pi and OpenCode harnesses and a Hermes container behind one RPC contract, with models served by the API's OpenAI-compatible `/agents/model` port, workspace tools gated by the permission mode, and every reply streamed into chat as it is generated. OpenAI Agents joins as a remote harness through the same `agent-harness` chat provider. The sandbox worker moves to Sandbox SDK 1.0 with app-owned `Workspace` and `Computer` classes, absorbs the computer worker, and keeps caches and browser profiles with `DirectoryBackup`.
- Updated dependencies [6967a07]
  - @ngriffin_uk/polychat-schemas@1.3.0
  - @ngriffin_uk/polychat-utility-core@0.3.1

## 0.2.0

### Minor Changes

- 33133cc: Centralise every authored prompt in a catalogue and a retrieval package. `library-prompts-catalogue` holds all prompt text and fragments as data with a validating schema, variables and conditionals; `ai-prompts` retrieves entries by id, task or variant, renders `{{variable}}` templates, and composes the chat, meta-assistant, sandbox, memory, document, agent, sandbox-worker, provider and panel prompts. Hardcoded prompts are removed from `ai-providers` (image styles and guardrail policies), `ai-functions` (task system prompts), `ai-agents`, `schemas` (council member prompts, teammate and platform teammate briefs) and the API and sandbox worker services, which now source their text from the catalogue.
- ece96c4: Add the provider primitives package and move every provider implementation into it. `ProviderLibrary` owns categorised bootstrapping, alias and lifecycle resolution, per-category decorators, and host error mapping, and providers receive a `ProviderRuntime` (`ProviderHost` plus a resolver for sibling providers) instead of importing host modules. Platform credential detection, user-versus-platform API key resolution, and provider fallback move there from the API. `utility-server` holds the server helpers those providers share, and the API and sandbox Workers resolve providers through the library.
- c126d04: Add model governance to Work. Workspaces can search Hugging Face, import models and datasets pinned to a commit, and review static inspection evidence that never loads the weights. Approvals follow versioned policies with dry runs, exceptions and expiry. Suites can be compared across serving routes with confidence intervals, and fine-tunes run on Hugging Face Jobs from governed conversation snapshots with lineage and a compute record. Approved versions can be served on dedicated Inference Endpoints, drift is caught by nightly replays, and any route or version exports as a CycloneDX ML-BOM. Workspaces can enforce approved routes in project chats, and generations carry route and version tags. Each workspace connects its own Hugging Face account or organisation under Govern, with the platform token as an optional default, and retiring a deployed route deletes its endpoint. Training moves from Profile to Models › Build, and Hub staging for Bedrock imports is keyed by commit.

### Patch Changes

- 6db7a00: Add the experimentation primitives. `library-flags` is an OpenFeature-shaped evaluation contract with a rules provider (deterministic bucketing from the targeting key, weighted splits, targeting, enable gates), a Cloudflare Flagship binding adapter and a layered provider that lets the dashboard override code. `ai-experiments` defines flags and experiments in code, assigns users with `feature_flag.evaluation` exposure events, runs work under an assignment, tracks outcomes with assignments attached, and runs offline variant sweeps with metrics. The API wires a per-request `Experiments` into the service context, tags AI generation telemetry with `experiment.<key>` properties, gates the flagged cron tasks through flags whose defaults come from the existing environment toggles, accepts an optional `FLAGS` Flagship binding, and serves `GET /flags/bootstrap`. Cron `enabledWhen` may now be asynchronous.
- Updated dependencies [ece96c4]
- Updated dependencies [6db7a00]
- Updated dependencies [ece96c4]
- Updated dependencies [ece96c4]
- Updated dependencies [33133cc]
- Updated dependencies [ece96c4]
- Updated dependencies [4968623]
- Updated dependencies [b4c0c65]
- Updated dependencies [d3f1df3]
- Updated dependencies [297b848]
- Updated dependencies [3c23660]
- Updated dependencies [462cbe7]
- Updated dependencies [b105d00]
- Updated dependencies [d25fd94]
- Updated dependencies [5ead2cc]
- Updated dependencies [dd4389b]
- Updated dependencies [462cbe7]
- Updated dependencies [b105d00]
- Updated dependencies [c126d04]
- Updated dependencies [b105d00]
- Updated dependencies [b105d00]
- Updated dependencies [90f7110]
- Updated dependencies [b105d00]
- Updated dependencies [251ac59]
- Updated dependencies [41bb6a8]
- Updated dependencies [67b52ed]
- Updated dependencies [67b52ed]
- Updated dependencies [ee31a6d]
- Updated dependencies [ee31a6d]
- Updated dependencies [67b52ed]
- Updated dependencies [ee31a6d]
- Updated dependencies [169e2f5]
- Updated dependencies [6966643]
- Updated dependencies [1e5cafb]
- Updated dependencies [462cbe7]
- Updated dependencies [e4ba666]
- Updated dependencies [1df361b]
- Updated dependencies [6e76041]
- Updated dependencies [b105d00]
- Updated dependencies [d3f1df3]
- Updated dependencies [57f8a16]
- Updated dependencies [07290f2]
- Updated dependencies [cb9ddcc]
  - @ngriffin_uk/polychat-ai-telemetry@0.2.0
  - @ngriffin_uk/polychat-schemas@1.2.0
  - @ngriffin_uk/polychat-ai-models@0.2.0
  - @ngriffin_uk/polychat-library-tools@0.3.0
  - @ngriffin_uk/polychat-ai-prompts@0.2.0
  - @ngriffin_uk/polychat-utility-server@0.2.0
  - @ngriffin_uk/polychat-library-registry@0.3.0
  - @ngriffin_uk/polychat-utility-core@0.3.0
