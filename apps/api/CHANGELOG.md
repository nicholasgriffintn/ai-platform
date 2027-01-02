# @assistant/api

## 1.20.0

### Minor Changes

- 5458c81: Feature flags are now defined in a single registry in code (`APP_FLAGS` in `config/flags.ts`) instead of being scattered across env var checks and a separate task-flags config. Every flag is evaluated through `evaluateFlag(env, key)`, which resolves in order: Flagship (when the `FLAGS` binding is configured), then the environment variable override, then the code default.

  All existing flags keep their current env var names and behaviour. The age gate and captcha checks are now async — internal callers have been updated. The `/flags/bootstrap` endpoint only exposes flags marked as `client` exposure; server-operational flags (age gate, captcha, task schedules, Discover sync) are no longer included in the bootstrap response.

  A new `discover_background_sync` flag controls whether Discover's scheduled background sync runs. It defaults to on; set `DISCOVER_BACKGROUND_SYNC_ENABLED=false` to disable it (already disabled in the development environment). Manual Discover refreshes are not affected.

- 8363b54: Added Cloudflare AI Gateway as a model provider. Set CLOUDFLARE_API_TOKEN to a gateway token from your Cloudflare dashboard, together with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_GATEWAY_ID, and the gateway's models appear in the catalogue with their provider-prefixed IDs.

  Requests go through the gateway's OpenAI-compatible universal endpoint, authenticated with the cf-aig-authorization header. Upstream provider credentials are resolved by the gateway itself from its stored credentials or Unified Billing, so no per-provider API keys are needed on this side. Gateway features such as caching, rate limiting and logging apply to every request.

- 146f704: The API reference at `/openapi` now describes the successful response of every endpoint, and the web and iOS apps use clients generated from it.

  Fixed along the way:

  - On iOS, scrolling up in a long conversation loads the earlier messages.
  - On iOS, turning the Discover evening edition on or off is saved, calendar sharing works again and background tasks show their titles.
  - The teammate marketplace can be filtered by tag, limited and paged, and featured teammates appear.
  - Your task list leaves out finished tasks unless you ask for them.

- ac7e99c: Added 23 new model providers. SambaNova, SiliconFlow, Novita AI, DigitalOcean, Crusoe, Scaleway, Modal, Venice AI, Phala, OCI Generative AI, Vultr, Tinfoil, NEAR AI, Poe, Eden AI, Helicone, IO.NET and Boundless are available as OpenAI-compatible providers — set their API key and their models appear in the catalogue. Databricks and Snowflake Cortex connect through your workspace host or account identifier alongside the API token. GitLab Duo, IBM watsonx.ai and SAP AI Core are supported with their own sign-in flows: a GitLab token, an IBM Cloud API key with project ID, or an SAP AI Core service key with deployment ID.

  OpenAI-compatible provider endpoints can now include environment placeholders in their base URL, so providers whose address depends on your workspace (Databricks, Snowflake) work without code changes. OCI Generative AI defaults to the Chicago region and accepts a base URL override for other regions.

  The desktop app can also use Atomic Chat as a local model runtime alongside Ollama, LM Studio and llama.cpp — add it in runtime settings and its locally served models appear in the model picker. LM Studio was already supported as a local runtime.

- 8363b54: Providers that need several connection values — Databricks, Snowflake Cortex, watsonx, SAP AI Core and Cloudflare AI Gateway — can now be configured end to end from Profile → Providers. The configuration dialog asks for each required value (workspace URL, account identifier, project ID and so on) alongside the secret, stores everything encrypted, and remembers the non-secret values when you return to edit. Leaving a secret field blank when updating keeps the saved value.

  Provider names in the list now show their proper display labels instead of raw identifiers. Providers configured with a single API key are unchanged, and previously saved keys keep working.

- 74e0fdf: Provider configuration dialogs now show instructions and links for finding each required credential — for Cloudflare (Account ID, Workers AI tokens, AI Gateway IDs and tokens), Databricks, Snowflake Cortex, watsonx, SAP AI Core, Twilio and AWS messaging, AWS access keys generally, and documentation links for every single-key chat provider.
- 22d1394: Cloudflare AI Gateway and Workers AI can now be configured by each user, and Polychat no longer needs either to run.

  **AI Gateway routing is optional.** When the AI binding is configured, chats and other provider requests go through the platform's AI Gateway. Set AI_GATEWAY_TOKEN as well if that gateway requires authentication. Without the binding, providers that previously proxied through the platform's Cloudflare AI Gateway (including Anthropic, OpenAI, Cohere, Google AI Studio, ElevenLabs, Replicate, Ideogram, Mistral, fal, DeepSeek, xAI, Groq, OpenRouter, Parallel and Cerebras) connect directly to the provider's public API using the resolved credentials. Users who configure their own AI Gateway in Profile → Providers (account ID, gateway ID, gateway token) have their requests routed through their own gateway instead, billed to their own Cloudflare account.

  **Breaking: Workers AI and the AI Gateway provider require configuration.** Every Workers AI feature (chat, transcription, speech, Flux live voice, decisions, extraction, reranking, semantic search, file-to-Markdown conversion and drawing repaints), and the cloudflare-ai-gateway provider, resolve access in a fixed order: the user's own configuration from Profile → Providers first, then platform environment variables, then the wrangler AI binding, and finally a clear configuration error. Users who configure Workers AI (account ID and API token) or their own AI Gateway (account ID, gateway ID, gateway token) are billed to their own Cloudflare account. Operators who want platform-provided access can set the equivalent environment variables (CLOUDFLARE_ACCOUNT_ID with CLOUDFLARE_API_KEY for Workers AI; CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_GATEWAY_ID and CLOUDFLARE_API_TOKEN for the AI Gateway provider), or configure the AI binding in wrangler, which enables both as platform configuration. Without any of these, the models are unavailable. Shared background work that belongs to no single user, such as Discover story clustering and the nightly film and TV index, only runs with platform access. The provider id is now consistently workers-ai (workers remains as an alias).

  Single-key providers are unaffected: users configure their API key as before.

  Live voice now shows Workers AI as ready whenever you can reach it, whether through your own configuration, the platform keys or the binding. Bedrock, like other providers, no longer falls back to platform credentials when your own stored key cannot be read. Repainting a drawing now counts as one generated image in your usage. Images, music and video can now be generated through any configured provider that offers a suitable model. Video progress updates and Replicate transcription work again. Mistral transcription no longer needs AI Gateway. The Hacker News tool no longer needs browser rendering. The unused S3VECTORS_AWS_ACCESS_KEY and S3VECTORS_AWS_SECRET_KEY variables have been removed; S3 Vectors uses the credentials saved in your profile.

### Patch Changes

- 19414f6: Choosing Mistral moderation as your Guardrails model works again. Messages no longer fail with "Model configuration not found".
- ac7e99c: Tool calls now work in non-streaming replies from OpenRouter, Vercel AI Gateway, Fireworks, DeepInfra, GitHub Copilot, Azure OpenAI and the other OpenAI-compatible providers that previously reported an empty response. Vercel AI Gateway, Requesty, Inference.net, Morph and OpenCode use their current API addresses.

  Amazon Bedrock models can now call tools and use the results in the rest of the conversation. Kimi for Coding and Thinking Machines models now receive messages and tools in the format they expect, so multi-step tool use works with both.

  For package users, `formatMessages` and `formatTextGenerationPrompt` take the chat provider instead of its name, and `formatProviderResponse(provider, data, options)` replaces `ResponseFormatter.formatResponse`.

- ac7e99c: The Replicate model catalogue picked up eight new models: Seedance 2.6, Nano Banana 3, FLUX 3.1 Image, Kling 4.5 Preview, Lyria 4, FLUX Video Upscale V2, Seedream 4.5 and Gemini Transcribe 1. They appear in the generation studio alongside the existing Replicate models, with their full input options.

  Nano Banana Pro now exposes the `allow_fallback_model` option, which lets it fall back to a backup model when Google's API is at capacity instead of failing with a rate limit error.

  Generated media no longer fails early on long video runs: generation polling now waits up to about an hour instead of roughly half an hour, covering 4K and long-form clips. Predictions that Replicate aborts (for example when a deadline is reached before a run starts) are now marked as failed instead of being polled until they time out.

  The data retention note for Replicate models now reflects Replicate's actual policy: prediction inputs and outputs are deleted automatically after about an hour, so generated media should be treated as transient until saved.

- ac7e99c: Messages that begin with a bracket or brace but are not valid JSON keep their text when a conversation is reopened. Goals waiting for you to take over now say so instead of asking for approval, teammate runs start reliably without an existing conversation, and promoting a model alias no longer fails when no approval is needed.

  When you are signed in, models can now use your approximate location, worked out from your network, for questions such as the weather. It is shared with the model provider that handles your request.

  For package users, chat providers now return a typed `ProviderResponse` instead of `any`. Narrow it with `isProviderPayload` or `requireProviderPayload`, or read it with `readProviderText` and `readProviderToolCalls`.

- ac7e99c: Background tasks recover more reliably. A task that fails on its last attempt now always runs its clean-up, and a large OCR batch resumes from the step it reached instead of starting its current check again.

  For package users, `library-tasks` no longer exports `settleTaskFailure`, `settleTaskSuccess`, `finalFailureError`, `TaskSettlement` or `SettleTaskOptions`; let your workflow engine own retries. Durable steps in `ai-workflows` gain `sleep(name, seconds)`, which hosts that supply their own `TaskSteps` must implement, and `createWorkflows` takes an optional cron type. `schemas` no longer exports `taskExecutionSchema` or `TaskExecution`; use `adminTaskStepSchema`.

- Updated dependencies [8363b54]
- Updated dependencies [ac7e99c]
- Updated dependencies [146f704]
- Updated dependencies [ac7e99c]
- Updated dependencies [ac7e99c]
- Updated dependencies [8363b54]
- Updated dependencies [ac7e99c]
- Updated dependencies [74e0fdf]
- Updated dependencies [ac7e99c]
- Updated dependencies [ac7e99c]
- Updated dependencies [22d1394]
- Updated dependencies [ac7e99c]
  - @ngriffin_uk/polychat-ai-providers@0.13.0
  - @ngriffin_uk/polychat-library-model-catalogue@0.9.0
  - @ngriffin_uk/polychat-schemas@2.0.0
  - @ngriffin_uk/polychat-ai-integrations@0.11.0
  - @ngriffin_uk/polychat-ai-models@0.8.0
  - @ngriffin_uk/polychat-library-goals@0.1.3
  - @ngriffin_uk/polychat-library-tasks@1.0.0
  - @ngriffin_uk/polychat-ai-workflows@1.0.0
  - @ngriffin_uk/polychat-ai-agents@0.4.13
  - @ngriffin_uk/polychat-ai-functions@0.3.13
  - @ngriffin_uk/polychat-ai-model-providers@0.3.14
  - @ngriffin_uk/polychat-ai-billing@0.3.13
  - @ngriffin_uk/polychat-ai-skills@0.2.10
  - @ngriffin_uk/polychat-ai-telemetry@0.4.6
  - @ngriffin_uk/polychat-library-benchmarks@0.2.10
  - @ngriffin_uk/polychat-library-chat@1.5.2
  - @ngriffin_uk/polychat-library-interactions@0.1.11
  - @ngriffin_uk/polychat-library-model-registry@0.3.9
  - @ngriffin_uk/polychat-library-sites@0.3.10
  - @ngriffin_uk/polychat-library-skills-catalogue@0.5.1
  - @ngriffin_uk/polychat-library-tools@0.5.1
  - @ngriffin_uk/polychat-utility-server@0.9.1

## 1.19.0

### Minor Changes

- 05e0052: Cloud coding agents now read, search and edit files with dedicated tools, recover from failed steps, and run your quality checks before they finish. The prompt strategy setting has gone, because the agent now works out its own approach for each task.
- 05e0052: New models, price changes and retirements now reach Polychat soon after models.dev lists them, without waiting for a release. Models that models.dev no longer lists are no longer offered. Cached input, cache write and long-context prices follow the published rates.

  Package users: catalogue lookups such as `getModels` and `getModelConfigById` are now asynchronous, so `await` them. Call `configureModelCatalogue` with a function that returns the catalogue you want to use. Without it, lookups cover only the models bundled with Polychat. The catalogue package exports `buildModelCatalogue` and `parseModelsDevCatalogue` in place of the stored data, and no longer has `/resolved`, `/schema` or `/files` entry points.

- 05e0052: The desktop app can now run GitHub Copilot, Gemini CLI, Mistral Vibe, Cursor and Grok alongside Claude Code, Codex and OpenCode. Install the agent's command-line tool, sign in to it, then choose it as the agent for a conversation. Every agent now keeps its session between messages and asks for approval in Polychat. Claude Code and Codex need Node.js installed.
- 05e0052: Polychat's MCP endpoints support the latest version of the Model Context Protocol as well as earlier ones. Feeds can now be RSS, Atom, RDF or JSON Feed. The admin `GET /metrics` endpoint has been removed.

### Patch Changes

- ea2efe3: Discover clears out old "For you" cards. Events disappear once they end, questions and suggestions go after a day and a half, and Poly avoids repeating ones it showed recently.
- 8c14d5e: Discover shows when it reaches its monthly budget. Review the cap in Discover settings and resume the routine when it has budget available again. Discover remains readable when an edition or episode model is unavailable, retries interrupted live refreshes, and tries a backup model when a news story fails to generate.
- 05e0052: Training and deployment plans now use Hugging Face's current GPUs and prices, including 2× and 8× options that were missing before.
- Updated dependencies [ea2efe3]
- Updated dependencies [8c14d5e]
- Updated dependencies [05e0052]
  - @ngriffin_uk/polychat-schemas@1.20.0
  - @ngriffin_uk/polychat-ai-models@0.7.0
  - @ngriffin_uk/polychat-ai-providers@0.12.0
  - @ngriffin_uk/polychat-library-model-catalogue@0.8.0
  - @ngriffin_uk/polychat-ai-billing@0.3.12
  - @ngriffin_uk/polychat-ai-agents@0.4.12
  - @ngriffin_uk/polychat-ai-functions@0.3.12
  - @ngriffin_uk/polychat-ai-model-providers@0.3.13

## 1.18.0

### Minor Changes

- 75f2096: Your iPhone calendar, Apple Health and location now sync to Polychat and show up everywhere Discover does. Under iPhone data in Settings, turn on Calendar to add every calendar on your phone as a Discover source: your upcoming events appear on the Discover page and Poly plans around them, just like a connected Google Calendar. Apple Health now syncs sleep, steps, resting heart rate and heart rate variability through the day. Turn on Where I am for line status and weather near you, and allow location Always to keep it current as you move around.

  Discover's Now feed also includes status for the lines you pick in Your day, plus lines near you. Three iPhone widgets show all of this from your Polychat feed: Today for what's next, Line status for your lines, and Health for your vitals compared with your usual.

### Patch Changes

- 43975f2: Fix desktop Codex sessions with CLI versions that require the app version. Size tasks sent to Ollama using the messages relayed to the desktop and the model’s running or configured context length when available.
- Updated dependencies [43975f2]
- Updated dependencies [75f2096]
  - @ngriffin_uk/polychat-library-chat@1.5.1
  - @ngriffin_uk/polychat-schemas@1.19.0
  - @ngriffin_uk/polychat-ai-integrations@0.10.0

## 1.17.0

### Minor Changes

- 765754a: Polis, Verbatim, Strudel, Charades, Photo Sorter and Twenty Questions now come from Pashi instead of being built into Polychat. If you have linked Pashi, they appear in your apps and open full-page, with nothing to do. If you have not, sign in to Polychat from pashi.app to link it and they come back. Shared Polis towns now open on pashi.app. In a chat, Poly writes, saves and lists Strudel patterns with Pashi's tools rather than a built-in one, and Pashi's generators and converters are reached the same way, so the Pashi Generator Toolkit recipe has been removed.
- 73a3a85: Discover editions now show one card per story, like the live feed, with the number of outlets covering it. A topic whose articles mostly belong to one story shows that story's coverage straight away: what the outlets agree and differ on, how each tells it and what is missing. There is no longer a button to compare coverage, because the comparison is kept up to date as new outlets report. Discover can also bring back the earlier story behind something you read recently, as a "then and now" card.
- f6cde2d: Stories now open inside Discover. Choosing a news card opens the whole story beside your feed: the overview, how it developed, each outlet's angle with who broke it, what outlets agree and differ on, quotes, the people and organisations involved, earlier stories it continues, and your own chats, notebooks and memories that mention them. Ask Poly about the story from the same panel. People and organisations open there too, with the outlets that mention them most and a Follow button. Links to a story, a person or the coverage view open Discover with that item showing.

  A new "This week" card beside your reading leads with the most covered story, then names rising and fading, which topics each outlet covered this week against last week, and stories losing coverage. See all opens the full view with topic share by week and an outlet by topic attention map. Closing a story or card returns you to the same place in your feed.

  Every news category you choose now feeds stories, not only the articles picked for your feed. Related articles join into fewer, fuller stories without broad names like a country pulling unrelated events together. Feed cards show one card per story with its outlet count and overview, and stories with one outlet but several articles get an overview too. Poly can compare how outlets covered a story and follow a person or organisation for you.

- 074e50f: Discover now groups news into stories. When several outlets cover the same event, their articles join one story with a short overview, what the outlets agree and differ on, what is missing and how each outlet tells it. Open a news article in Discover and choose Full story to see it. The feed also shows one card per story, with the other outlets listed under it, instead of repeating the same event several times.
- 074e50f: Stories in Discover now show quotes, people and what came before. Quotes appear with the speaker, their role and the outlet that carried them, and only when the words appear exactly in the article. People and organisations link to their own pages, which list every story they appear in and what they have said. Before this links a story to earlier coverage of the same subject, including older background. Stories close after five quiet days, and later coverage opens a new story linked to the old one. Poly can now read a story and find related stories when you ask about the news.
- 1fcffa3: Chatting now needs an account. Polychat-hosted models are part of Pro, and free accounts chat with their own provider keys or on-device models. Voice and semantic search are part of Pro too, and free accounts keep keyword search.

  Models you choose for background work now stay in charge: if they fail, the job fails rather than quietly switching to a platform model. Official benchmarks no longer run on a schedule.

- b52cd0d: The assistant now checks HTML and SVG artifacts before showing them. It renders the draft once in an isolated browser under the same sandbox rules as the artifact viewer, sees desktop and mobile screenshots with any console errors, page errors, blocked requests or sideways scrolling, and fixes what it finds before presenting the artifact. Previews are limited to three per response and never load web addresses.
- 57459ac: Skills now work as slash commands. Type `/` in the composer to see your skills alongside the usual commands, and pick one to apply its full instructions to that message, whether or not the assistant would have chosen it. Search ranks exact names first, then names that start with or contain what you typed, then descriptions.

  Skills can also say who may start them. Turn off **Slash command** to keep a skill out of the composer, or turn on **Only when invoked** so the assistant never picks it by itself, which suits workflows with side effects. Both switches sit under the skill document in the editor, and `SKILL.md` files can set them with the `user-invocable` and `disable-model-invocation` frontmatter fields. When saving a skill from a conversation, the assistant can set them too.

### Patch Changes

- d4db04d: Tool definitions sent to models are about 7% smaller. `toToolInputJsonSchema` now drops JSON Schema noise from Zod output, such as safe-integer bounds, `false` and empty defaults, and duplicate union branches, and folds literal unions into a single `enum`. Inputs are still validated against the original Zod schema.
- 0618467: Discover now explains Polychat to anyone without an edition of their own. Signed-out visitors see a welcome with a sign-in button, and free accounts see how to add their own keys or move to Pro. The starter edition covers councils, Work, Sites and pets as well, with more ideas to try under For you. The composer now asks signed-out visitors to sign in instead of showing an error, and the bottom of the Discover feed no longer sits under the composer.
- c13ca74: Pashi can now judge Charades on your linked account. A Pashi link can ask the decision model for a verdict, always on the default decision model.
- 9d2d8c3: Perplexity's Agent API is now available as a provider. Pick Perplexity Agent in the model picker to chat with Sonar and Perplexity-hosted models, plus Claude, GPT, Gemini and Grok models served through Perplexity, using your Perplexity API key.
- a9d4bd1: Discover's On this day line now picks an uplifting moment from history, such as a discovery, first or cultural milestone, and skips the day rather than leading with a tragedy.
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
- Updated dependencies [b1f2dbc]
- Updated dependencies [9d2d8c3]
- Updated dependencies [b52cd0d]
- Updated dependencies [f6cde2d]
- Updated dependencies [57459ac]
  - @ngriffin_uk/polychat-schemas@1.18.0
  - @ngriffin_uk/polychat-ai-integrations@0.9.0
  - @ngriffin_uk/polychat-library-tools@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.12.0
  - @ngriffin_uk/polychat-utility-server@0.9.0
  - @ngriffin_uk/polychat-ai-models@0.6.0
  - @ngriffin_uk/polychat-library-policy@0.6.0
  - @ngriffin_uk/polychat-ai-providers@0.11.0
  - @ngriffin_uk/polychat-library-skills-catalogue@0.5.0
  - @ngriffin_uk/polychat-library-chat@1.5.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.4
  - @ngriffin_uk/polychat-ai-agents@0.4.11
  - @ngriffin_uk/polychat-ai-functions@0.3.11
  - @ngriffin_uk/polychat-ai-billing@0.3.11
  - @ngriffin_uk/polychat-ai-experiments@0.2.10
  - @ngriffin_uk/polychat-ai-model-providers@0.3.12
  - @ngriffin_uk/polychat-ai-sandbox@0.2.10
  - @ngriffin_uk/polychat-ai-skills@0.2.9
  - @ngriffin_uk/polychat-ai-telemetry@0.4.5
  - @ngriffin_uk/polychat-library-benchmarks@0.2.9
  - @ngriffin_uk/polychat-library-flags@0.3.3
  - @ngriffin_uk/polychat-library-interactions@0.1.10
  - @ngriffin_uk/polychat-library-model-registry@0.3.8
  - @ngriffin_uk/polychat-library-sandbox@0.3.10
  - @ngriffin_uk/polychat-library-sites@0.3.9
  - @ngriffin_uk/polychat-ai-workflows@0.3.2
  - @ngriffin_uk/polychat-library-tasks@0.3.2

## 1.16.0

### Minor Changes

- 150be98: Export everything you made. Profile, Chat History, Export everything now downloads your chats, memory, sources, outputs, tasks, recipes, app records, earlier revisions and files as a ZIP, with a manifest of every section and anything left out. Large accounts download in several parts. Credentials and other people's work are never included.
- 8a4bbaf: Generated images, video and audio now carry a machine-readable provenance mark that stays with the file when you download it. Content Credentials and other marks from the model provider are kept exactly as they arrived, and files without one get a Polychat mark that labels them as AI-generated. Marks are signed on deployments that set `PROVENANCE_SIGNING_KEY`.

  To check a file, look up its SHA-256 at `GET /provenance/{fingerprint}`. The result says how the file was handled, including files recorded without an embedded mark. Signing keys are published at `GET /provenance/keys`.

- d29cc10: MCP connections now work with servers on the new stateless `2026-07-28` protocol as well as session-based servers. Polychat picks the right one for each server automatically, so there is nothing to change on existing connections. Signing in to an MCP server now identifies Polychat with a Client ID Metadata Document where the server accepts one, and checks that the sign-in response came from the expected issuer.
- 7f6655e: Connect Pashi to your Polychat account. Approve Pashi in Polychat and it runs its AI on your plan and your default models, with a key that cannot reach your chats, projects or files. Polychat can then use Pashi tools for you, and on Pro that includes converting images, audio, video and documents from your chat. Pashi shows in Plugins with its connection status. Connecting again replaces the old key, and disconnecting from Plugins or from Pashi ends access in both directions. Device sign-in now tells you when a name comes from the device itself, so Polychat cannot vouch for it.

### Patch Changes

- 5edfedc: Polychat now tells you that you are talking to an AI from the start of a conversation. The line sits under the composer on web and desktop, including the home screen, and appears on new chats on iPhone, iPad and Apple Watch.

  Messages that mention suicide or self-harm now get support details at the top of the reply, whether or not guardrails are on. The details also appear when guardrails stop a message, and in connected channels when the assistant would otherwise stay quiet.

- 457ff99: Images in chat replies now open in the file viewer when you click them, and generated images show in their file view. **Check this file** only appears for files stored in Polychat. Second opinion now only asks models you can use. The run credit cap setting says what it does and matches the other settings.
- fd91d91: Discover now learns from what you skip as well as what you open. Topics you keep scrolling past move down the page, and each page leads with what you tend to read.

  Reading now splits into what is new since you last looked and what came earlier, so you can tell when you are caught up. Stories show their article image, link to the Hacker News or Lobsters discussion, and list the other outlets covering them.

  Artists you listen to now bring you their new releases instead of loosely related news. If a connected service stops working, Discover says so in plain words at the top of the feed. A day with nothing in your calendar no longer shows as an error.

  Discover's page now adapts to what it has. Posters run across the top and scroll when they do not all fit. Reading is a masonry that keeps cards where they are as more stories load, and Coming up, For you, and Watching and listening sit in a sidebar beside it that scrolls with the page and stays put once you reach its last card. On narrower screens the sidebar becomes a strip above Reading.

  Discover is also much lighter to use. Scrolling no longer re-downloads every story image or redraws the page, and the app stops redrawing the conversation and composer on a timer, which keeps it smoother while you chat with models.

- 7f6655e: Discover now picks interests from what you actually do. Its own topic searches and upcoming episode listings no longer count as evidence, so a show stops coming back once you stop engaging with it. Interests with no recent activity rest, and only the last week of opened stories moves a topic up.
- 8fcabd3: Polychat now feels quicker across web, desktop and iOS. Replies start sooner, long replies stream more smoothly, and the web and desktop apps download less before they open.

  The inbox and bulk read actions respond faster, hosted computer actions take less time, and opening chats on desktop no longer holds up the window. Desktop can take up to 10 minutes to notice a newly installed agent CLI.

- 7f6655e: Discover's feed now stays current through the day. Stories more than a day old no longer jump to the top, older stories leave the feed three days after they were published, and live news keeps its place alongside your interests instead of being pushed out by the morning's research.
- 9900df9: Provider safety filters now stay on for image and video generation, so they can no longer be turned down in model options.
- 5c52117: Tools from connected MCP integrations now get the same intent check as other external actions, even when the integration says a tool only reads. A call that does not match what you asked for will ask you first, so you may see the occasional extra approval. A tool marked as both read-only and destructive now counts as destructive.
- b571a91: Nano Banana Pro, SDXL Lightning, MusicGen and Hunyuan Video work again from the Replicate page, and finished predictions show their image, audio player or video. Safety settings we control no longer appear as options you can change.

  Errors are clearer: when a provider rejects a request you see the reason, and a failed run shows its banner straight away.

  Second opinion now picks reviewers from your own model tiers, always on different providers from each other, checks the answer you asked about, and tests it against what your tools actually returned. Tool results, arguments and approval details read as plain labelled text instead of raw JSON, and leaked model control text no longer reaches your replies. Inline images in chat now display, and they stay out of conversation titles.

  Your connected MCP integrations now show as ready when the assistant looks for them, and you can keep chatting after a reply that is waiting on setup.

- f824dd2: Runs can now stop at a limit you set, and a run that fails on our side costs nothing.

  - Set **Run credit cap** in chat settings, or send `budget.credits` to the Responses API. The run stops before it could go over, and you are never charged more than the cap.
  - A run that fails on our side costs nothing. Credits it used are returned automatically and shown on the run.

- 777a55e: Cancelling a queued sandbox run now stops it, and a run that loses its worker connection, stops responding or is interrupted now fails and returns its held credits instead of staying in progress. Cancelled and finished tasks stay that way when a run finishes at the same moment, and two conflicting status changes now ask you to refresh. Two admins deciding the same hire can no longer both win, and a manual pause on a teammate is no longer replaced by a budget pause. On iOS, Apple Health sharing now belongs to the account that turned it on and ends at sign-out, so turn it on again after updating or signing back in, and opening the app offline keeps you signed in. Notes save your last edits when you leave mid-save, the microphone turns off when you leave the chat, spoken replies no longer get stuck on generating, and a failed dictation session no longer looks live. Generated images and Google Fonts now show in site previews, and the preview no longer comes up blank where a browser blocks its sandboxed frame from loading files. Sites hold refinements and manual edits until image generation finishes. On desktop, reopening a terminal straight after closing it keeps the new one working, and stopping an agent no longer hangs behind a stuck message. Logging in to several servers at once from the CLI keeps all of them.
- 7f6655e: Discover editions are far less likely to run out of memory, because each step now reads only the documents it needs. If a scheduled or manual recipe run is cut off, it now starts again once instead of sitting unfinished.
- 5a2391a: Discover's feed now holds still. Stories you have already been shown stay where they are instead of cycling back to the top, a reworded headline updates in place, and the same story from two outlets shows once.

  Hacker News, Lobsters and Hugging Face now refresh every two hours through the day instead of once each morning. Topic research drops results that are not about the topic, along with press releases and ranked buying guides, and old papers no longer appear as new.

  Interests now come from what you listen to, watch and open, rather than from whatever is on a public front page that day.

- e68f76a: Runs now have to show their work before they count as finished. Each completed task run is checked against what it actually did, and the task shows whether the result is verified, unverified or failed its checks. A run with no evidence stays in review for a person instead of being marked done, and the council now sees a run's evidence when it reviews the work.

  Generated documents, sheets, decks and Word, Excel and PowerPoint files are reopened and checked before a run can pass. Routines now show how often they finished with evidence over the last four weeks, alongside their settings.

- Updated dependencies [5edfedc]
- Updated dependencies [e0ffb42]
- Updated dependencies [6d1bb6e]
- Updated dependencies [fd91d91]
- Updated dependencies [8fcabd3]
- Updated dependencies [150be98]
- Updated dependencies [8a4bbaf]
- Updated dependencies [9900df9]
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
  - @ngriffin_uk/polychat-library-chat@1.4.3
  - @ngriffin_uk/polychat-utility-server@0.8.0
  - @ngriffin_uk/polychat-ai-providers@0.10.0
  - @ngriffin_uk/polychat-library-tools@0.4.7
  - @ngriffin_uk/polychat-ai-integrations@0.8.0
  - @ngriffin_uk/polychat-ai-billing@0.3.10
  - @ngriffin_uk/polychat-library-policy@0.5.1
  - @ngriffin_uk/polychat-library-sites@0.3.8
  - @ngriffin_uk/polychat-ai-model-providers@0.3.11
  - @ngriffin_uk/polychat-ai-agents@0.4.10
  - @ngriffin_uk/polychat-ai-functions@0.3.10
  - @ngriffin_uk/polychat-ai-models@0.5.2
  - @ngriffin_uk/polychat-ai-telemetry@0.4.3
  - @ngriffin_uk/polychat-ai-workflows@0.3.1
  - @ngriffin_uk/polychat-library-benchmarks@0.2.8
  - @ngriffin_uk/polychat-library-sandbox@0.3.9
  - @ngriffin_uk/polychat-library-tasks@0.3.1

## 1.15.0

### Minor Changes

- 7be58a1: Make Discover fit your day with editable weekly routines, dated exceptions, catch-up times, interests and mutes. See current context and a continuous feed with visible-story read receipts, and schedule morning and evening podcasts independently. Use TfL for optional London travel updates and connect OpenWeather for weather, then opt into quiet, budgeted updates in your shared Inbox and on your devices. Configure Your day directly or ask Poly to update it.

  Read place matches directly in Poly without duplicate tool messages, and stop a response after answering a setup question.

  Prevent Discover and Poly from crashing during interface updates.

  Keep stories removed from the live feed from reappearing through an older briefing on web, iOS and widgets.

- 18e8453: Connect Pashi to your Polychat account. Approve Pashi in Polychat and it runs its AI on your plan and your default models, with a key that cannot reach your chats, projects or files. Polychat can then use Pashi tools for you, and on Pro that includes converting images, audio, video and documents from your chat. Connecting again replaces the old key, and you can revoke it from Profile or disconnect from Pashi. Device sign-in now tells you when a name comes from the device itself, so Polychat cannot vouch for it.

### Patch Changes

- 7be58a1: Use your default model for Poly and keep teammate replies on their configured models. Model and tier choices now stay separate between chats, notebook and file conversations respect selected models, and evaluations and benchmark judges follow your personal and workspace model choices.
- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
  - @ngriffin_uk/polychat-schemas@1.16.0
  - @ngriffin_uk/polychat-utility-core@0.11.0
  - @ngriffin_uk/polychat-ai-billing@0.3.9
  - @ngriffin_uk/polychat-library-chat@1.4.2
  - @ngriffin_uk/polychat-ai-integrations@0.7.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.3
  - @ngriffin_uk/polychat-library-tools@0.4.6
  - @ngriffin_uk/polychat-utility-server@0.7.1
  - @ngriffin_uk/polychat-ai-agents@0.4.9
  - @ngriffin_uk/polychat-ai-experiments@0.2.9
  - @ngriffin_uk/polychat-ai-functions@0.3.9
  - @ngriffin_uk/polychat-ai-model-providers@0.3.10
  - @ngriffin_uk/polychat-ai-providers@0.9.2
  - @ngriffin_uk/polychat-ai-sandbox@0.2.9
  - @ngriffin_uk/polychat-ai-skills@0.2.8
  - @ngriffin_uk/polychat-ai-telemetry@0.4.2
  - @ngriffin_uk/polychat-library-benchmarks@0.2.7
  - @ngriffin_uk/polychat-library-flags@0.3.2
  - @ngriffin_uk/polychat-library-interactions@0.1.9
  - @ngriffin_uk/polychat-library-model-registry@0.3.7
  - @ngriffin_uk/polychat-library-sandbox@0.3.8
  - @ngriffin_uk/polychat-library-sites@0.3.7
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.7

## 1.14.0

### Minor Changes

- fd8fac0: Discover's feed stays fresh and gets better at what you like.

  - Top-ups at 08:00, 10:00, 13:00, 15:00, 19:00 and 21:00 bring in new posts from your services as well as news.
  - DEV brings the week's most popular articles, and DEV, Reddit, Hacker News and Lobsters skip low-engagement posts.
  - New videos from the YouTube channels you subscribe to show up as video cards, and podcast episodes as listen cards.
  - New sources: Hacker News, Lobsters and Hugging Face papers (switch them on under Sources), plus Readwise Reader's feed, what the people you follow on GitHub star, Stack Overflow questions in your top tags, podcast episodes on your topics from Listen Notes, and NASA's astronomy picture of the day.
  - Pick news categories (World, UK, US, Business, Technology, AI, Science, Climate, Health, Sport, Culture, Gaming) under News in Discover settings. Headlines and each category come from leading outlets such as the BBC, The Guardian, NPR, Ars Technica and Nature, and your topics use those stories first, searching the web only when they have little on it.
  - Follow any RSS or Atom feed under Your feeds in Discover settings, including the private RSS link Patreon gives you for each creator you support.
  - Tapping More or Less on a card now changes how often that source appears, and sources you open often get a little more room.
  - Topics you follow, ask for more of or save are researched every day. Interests Discover picks up from your services take turns instead, a couple a day, so a show on your watchlist no longer brings news about it every morning. Ones you open come round a little sooner.

### Patch Changes

- b1f3225: Discover episodes stay on their topic and say more.

  - Episodes are written from the research on their own topic, so stories from the rest of the day's edition no longer drift in.
  - Each chapter builds on the ones before it instead of repeating the same point.
  - New seasons are drawn with the real people, companies and products in the story instead of invented symbols, and the narration no longer describes the pictures.
  - Episodes run shorter when there is less to say, rather than padding.

- be465ac: Models can read what their tools return again. Web search and other tool results now reach the model in full instead of only a "completed" status line, so answers use the sources that were found.
- Updated dependencies [fd8fac0]
  - @ngriffin_uk/polychat-schemas@1.15.0

## 1.13.0

### Minor Changes

- 80afaf2: Background work now starts straight away instead of waiting in line. Each task (knowledge indexing, Discover jobs, recipe runs, Work task runs and the rest) runs as its own Cloudflare Workflow, so a long Discover job no longer holds up everything behind it.

  - Retries pick up where a task failed instead of starting the whole task again, with growing pauses between attempts.
  - A Discover edition's follow-up work (covers, research, the listen, the episode, links, your week and tidying) now runs as one workflow, with each piece as its own step. Each episode chapter is scripted, narrated and illustrated in separate steps, so a failed illustration no longer means re-narrating the chapter.
  - Gathering reads each service and researches each topic as its own step, and knowledge indexing keeps its paid enrichment when only the embedding needs another try.
  - Polling tasks check back on a timer inside one run instead of queuing a fresh task each time.
  - Scheduled tasks sleep until they are due, however far away that is, and a task that is already overdue when its run starts goes straight ahead.
  - A task whose workflow run stops unexpectedly is picked up again within about 15 minutes instead of sitting in the queue. After repeated stops it is marked failed with the workflow's error.
  - Background tasks have moved out of profile settings into a new Admin area at `/admin`, reached from the settings menu. It shows what is running, waiting, scheduled and waiting on someone, a last-day summary per task type with average turnaround, and each task's live workflow status and every step attempt with its timing and error. Failed tasks can be run again and open ones cancelled from there.
  - Cancelling a task now stops its workflow run too.
  - Episodes, The Perch and other written pieces are much quicker. Writing that doesn't need reasoning now really runs without it on Workers AI, so an episode chapter is scripted in seconds rather than several minutes.
  - Long structured writing such as podcast scripts and episode chapters streams its result instead of waiting on one long request, so it no longer fails with Workers AI request timeouts. A model that goes quiet for a minute hands over to the next model in the lineup.
  - Voices for episodes, podcasts and wind downs are recorded several passages at a time, and a podcast's script, recording, storage and cover are separate steps, so a failed recording no longer pays for the script again.
  - Discover editions now see everything gathered for them. Tool results are no longer cut short before the model reads them, so followed topics get their news.
  - The newest Discover edition is always the one shown, whichever way its time was recorded.
  - Saving the same document twice no longer runs its paid enrichment twice.

### Patch Changes

- Updated dependencies [80afaf2]
  - @ngriffin_uk/polychat-ai-workflows@0.3.0
  - @ngriffin_uk/polychat-library-tasks@0.3.0
  - @ngriffin_uk/polychat-schemas@1.14.0
  - @ngriffin_uk/polychat-utility-core@0.10.0
  - @ngriffin_uk/polychat-utility-server@0.7.0
  - @ngriffin_uk/polychat-library-goals@0.1.2
  - @ngriffin_uk/polychat-ai-agents@0.4.8
  - @ngriffin_uk/polychat-ai-billing@0.3.8
  - @ngriffin_uk/polychat-ai-experiments@0.2.8
  - @ngriffin_uk/polychat-ai-functions@0.3.8
  - @ngriffin_uk/polychat-ai-integrations@0.6.3
  - @ngriffin_uk/polychat-ai-model-providers@0.3.9
  - @ngriffin_uk/polychat-ai-prompts@0.6.2
  - @ngriffin_uk/polychat-ai-providers@0.9.1
  - @ngriffin_uk/polychat-ai-sandbox@0.2.8
  - @ngriffin_uk/polychat-ai-skills@0.2.7
  - @ngriffin_uk/polychat-ai-telemetry@0.4.1
  - @ngriffin_uk/polychat-library-benchmarks@0.2.6
  - @ngriffin_uk/polychat-library-chat@1.4.1
  - @ngriffin_uk/polychat-library-flags@0.3.1
  - @ngriffin_uk/polychat-library-interactions@0.1.8
  - @ngriffin_uk/polychat-library-model-registry@0.3.6
  - @ngriffin_uk/polychat-library-sandbox@0.3.7
  - @ngriffin_uk/polychat-library-sites@0.3.6
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.6
  - @ngriffin_uk/polychat-library-tools@0.4.5
  - @ngriffin_uk/polychat-ai-models@0.5.1

## 1.12.0

### Minor Changes

- 69adfec: Telemetry now runs on Cloudflare Basin. Server events, metrics and AI generation signals go to a Basin Pipelines stream through the `TELEMETRY_STREAM` binding, and the admin `/metrics` endpoint reads them back with Basin SQL. The Analytics Engine and Beacon sinks are gone, along with their exports and settings.

  Every row records the environment and app it came from (`api`, `web`, `desktop` or `ios`), with typed columns for identity, session, path, country, AI usage and flag exposures, and anything else under `properties`. Filter `/metrics` with `environment` and `app`.

  Web, desktop and iOS send product analytics, including page and screen views, to the API in small batches, without a third-party script. The API stores them under the caller's session identity.

  Flags have one interface on both sides. The API resolves Flagship and code rules through `library-flags`, and clients resolve the same assignments with `useFlag(key, defaultValue)`, backed by the new `createBootstrapProvider` and `GET /flags/bootstrap`.

  ```ts
  const tone = useFlag("chat-tone", "control");
  ```

### Patch Changes

- b2cd20c: Discover loads faster, and items open straight away. The item shows as soon as you open it while Poly checks for an earlier conversation about it, with placeholders for the questions until it knows. Episodes and The Perch now say they're getting ready instead of showing an empty player.
- 176c49a: Files opens faster. The library now loads only the folders it shows and leaves out transcripts, summaries and other detail until you open a file.
- 00b5c89: The Perch and other spoken episodes now finish when the voice provider's moderation blocks a line. Only the blocked sentence is left out of the audio, and the transcript still shows it in full.
- Updated dependencies [69adfec]
  - @ngriffin_uk/polychat-ai-telemetry@0.4.0
  - @ngriffin_uk/polychat-ai-providers@0.9.0
  - @ngriffin_uk/polychat-library-flags@0.3.0
  - @ngriffin_uk/polychat-schemas@1.13.0
  - @ngriffin_uk/polychat-ai-billing@0.3.7
  - @ngriffin_uk/polychat-ai-experiments@0.2.7
  - @ngriffin_uk/polychat-ai-workflows@0.2.6
  - @ngriffin_uk/polychat-ai-agents@0.4.7
  - @ngriffin_uk/polychat-ai-functions@0.3.7
  - @ngriffin_uk/polychat-ai-model-providers@0.3.8

## 1.11.0

### Minor Changes

- 2a427dd: Discover is now the first thing you see. Open Polychat and the day's edition sits on the left while the right pane is ready for any question, to any model. The separate New chat button is gone: a question asked from Discover becomes a conversation in Chat, and opening a card or a listen takes over the right pane as before. On a phone, the edition comes first and an Ask bar at the bottom opens the composer. The Polychat wordmark and the new chat shortcut both lead to Discover.

  The Perch and Your week keep playing when you leave the page. A small player follows you to the bottom of the window with play, pause and a way back to the full stage, and the stage's address (such as `/?play=perch`) can be shared or bookmarked.

  Anyone without an edition of their own, including before signing in, sees Polychat's house edition: where to start, with each starter card on its own cover, what is new in the latest releases, and a weekly reading routine worth setting up. Signed in with Discover off, the same edition appears with a one-tap way to turn Discover on.

  New accounts start with a Getting started notebook that explains Chat, Teammates, Notebooks, Discover, Work and your keys. Discover also refreshes a little more quietly: live updates say which edition revision changed, so a page already showing it does not reload.

- 54bf2d3: Routines and teammates now run on your model choices instead of a built-in default model. Discover's morning and evening editions use your Writing choice, and every other routine, delegation, wake and channel reply from a teammate without its own model uses the new Teammates and routines choice. Both start on Workers AI models and can be changed in Model choices.

  Live voice hands harder questions to your Live voice hand-offs choice, or the best value OpenAI model you can use when you have not chosen one. Code completion, next edit and apply edit work the same way when left unchosen. A Shieldstral endpoint without `SHIELDSTRAL_MODEL` uses the one model it serves.

  Polychat no longer picks a default model anywhere on your behalf. An empty model picker means your chosen tier, and browser use runs on the conversation's own OpenAI model.

- 2a427dd: Teammates now carry your corrections into every run. When you have told a teammate to stop doing something, or to do it differently, that rule is placed in front of it on its next task, delegation, routine or channel reply, most repeated first and with your own words beside it. Rules that apply to one teammate stay with that teammate, and a rule only changes how it works, never what it is allowed to do.

### Patch Changes

- 2a427dd: Discover on iPhone and Apple TV opens and scrolls more smoothly. The edition shows as soon as it arrives, topic covers and episode art load side by side and are decoded off the main thread, and switching tabs no longer re-downloads the whole edition. Saving, hiding or following from a card updates in place instead of reloading Discover, and cover art is kept on the device so a second visit does not fetch it again.
- 8642a45: Discover recordings, episodes and wind-down voices now play at a steady, clearly audible level. Spoken audio is levelled as it plays, so a recording that used to start quiet or drift quieter as it went on holds its volume to the end. New recordings are also voiced in shorter runs so the voice stays even across a whole read.
- Updated dependencies [2a427dd]
- Updated dependencies [54bf2d3]
  - @ngriffin_uk/polychat-schemas@1.12.0
  - @ngriffin_uk/polychat-ai-models@0.5.0
  - @ngriffin_uk/polychat-ai-providers@0.8.0
  - @ngriffin_uk/polychat-ai-billing@0.3.6
  - @ngriffin_uk/polychat-ai-functions@0.3.6
  - @ngriffin_uk/polychat-ai-agents@0.4.6
  - @ngriffin_uk/polychat-ai-model-providers@0.3.7
  - @ngriffin_uk/polychat-ai-prompts@0.6.1

## 1.10.0

### Minor Changes

- 36500dd: Memories now keep the words they came from. Each new memory records a quote from your message and the chat it was in, and the memory's version history in Files shows it beside each change. Ask Polychat why it remembers something and it can answer with the quote.

  You can also bring your memory over from another assistant. In Files, start a new memory and choose Bring memory over from another assistant. Drop in a ChatGPT or Claude export (every .zip part Claude sends, or the conversations.json) or paste what Gemini, Meta AI or any other assistant knows about you, using the prompt provided. Polychat reads only your side of the conversations in the background and files what will still matter, each with the quote it came from. The export itself is not kept.

- dd3f0e0: Routines and teammates now run on your model choices instead of a built-in default model. Discover's morning and evening editions use your Writing choice, and every other routine, delegation, wake and channel reply from a teammate without its own model uses the new Teammates and routines choice. Both start on Workers AI models and can be changed in Model choices.

  Polychat no longer picks a default model anywhere on your behalf. An empty model picker means your chosen tier, and browser use runs on the conversation's own OpenAI model.

### Patch Changes

- Updated dependencies [36500dd]
- Updated dependencies [dd3f0e0]
  - @ngriffin_uk/polychat-schemas@1.11.0
  - @ngriffin_uk/polychat-library-chat@1.4.0
  - @ngriffin_uk/polychat-ai-models@0.4.0
  - @ngriffin_uk/polychat-ai-providers@0.7.0
  - @ngriffin_uk/polychat-ai-billing@0.3.5
  - @ngriffin_uk/polychat-ai-functions@0.3.5
  - @ngriffin_uk/polychat-ai-agents@0.4.5
  - @ngriffin_uk/polychat-ai-model-providers@0.3.6

## 1.9.0

### Minor Changes

- f9945b6: Choose the models Polychat uses behind the scenes. Profile → Model choices lists every background job, from titling and compaction to dictation, document reading, pictures and voice, and lets you pick a first choice plus fallbacks from the models your account can run. Fallbacks also step in when a model fails mid-job. Workspace owners and admins can set the same choices for a whole workspace under Models → Model choices, and those apply to its projects ahead of each member's own.

  Anything you leave alone runs on the platform defaults, which are now Workers AI models throughout. Discover, notebook studio drafts, podcast scripts and framing use the new Writing job instead of a chat tier. Sketches are now repainted with FLUX.2 [klein], and Gemma 4 can read images for Documents. When a model you picked is retired or no longer available to you, Waiting on you flags it and the job runs on your next choice until you replace it. Your previous transcription setting carries over as your Dictation choice.

  "Fill these in for me" ranks the models you can run for each job by the benchmark that suits it, optionally keeping to one provider you've connected, and shows the picks before you apply them. Documents now offers Mistral OCR, and GreenPT adds Metis for decisions and guardrails alongside DeepSeek V4.1 Flash 1017 and MiniMax M3. The Models page shows what actually runs for you for each background job.

  Model choices is now the one place for every model setting. Your default tier, default model and sandbox coding model moved there from Customise Chat, and are picked from the models you can run rather than typed in. The speech provider and model now come from the Voice job, and Customise Chat keeps the voice and expressiveness for whichever voice model is active. A speech model you had chosen carries over as your Voice choice. The Guardrails job now offers Llama Guard, TypeSafe's Jev and Mistral moderation, and the model you pick decides which checks run. Bedrock and Shieldstral stay as separate guardrail services in Customise Chat, and a previous TypeSafe or Mistral setting carries over as your Guardrails choice.

### Patch Changes

- f9945b6: Connected services read properly again. Trakt history loads instead of being blocked, remote MCP servers such as Marquee connect from Polychat's servers, and Discover keeps using the location on your profile when the saved setting is blank, so weather and local headlines return. Discover also reads this week's top Reddit posts on the topics you follow and the day's top DEV articles. A service that answers in a shape Discover cannot read now shows an error rather than "Nothing new". Discover no longer reads NASA's picture of the day, because NASA's service currently returns a placeholder instead of the picture.
- cc332ae: Discover research finds news again when your chosen web search cannot search by date: news lookups now use a search service that can. Discover now keeps an Interests document in your Discover notebook that lists what you keep coming back to and the activity that shows it, so research builds on the same interests instead of picking new ones every day. Today's edition gains fresh feed items through the day, and Discover gathers again before the evening edition. Editions leave out topics you hid, news older than yesterday and stale memories, and read only real newsletters from Gmail.
- b85014a: Pages Discover reads for you now show when they will be removed: a week for articles and a month for links filed into notebooks you follow. Saving or opening the card keeps the page. Knowledge documents now get a sensitivity when they are read, including a new Public level for published pages, and anything you set yourself is left alone. Administrators can see every account's queued, running and failed background work under Profile, Background tasks.
- Updated dependencies [f9945b6]
- Updated dependencies [cc332ae]
- Updated dependencies [b85014a]
  - @ngriffin_uk/polychat-ai-integrations@0.6.2
  - @ngriffin_uk/polychat-ai-providers@0.6.1
  - @ngriffin_uk/polychat-utility-core@0.9.1
  - @ngriffin_uk/polychat-schemas@1.10.1

## 1.8.1

### Patch Changes

- f6c165f: In a git folder, each desktop conversation now works on its own branch in a separate worktree, so your checkout stays as it was. Every turn shows the files it changed, and the conversation's Changes pane shows the whole branch with Commit and Open pull request; the pull request is built on GitHub through your GitHub connection. A Terminal pane opens a shell in the same folder and keeps its history when you come back.
- f6c165f: Teammates hear about red builds and requested changes. Once a teammate links the pull request it opened with `link_pull_request`, a failing CI run or a "changes requested" review on it sends the task back to that teammate with the failing checks or the review to fix, and passing CI is noted on the task. When a teammate reviewer asks for changes, its notes now go straight into the owner's next run. You can give a task both a builder and a reviewer, such as QA: set the reviewer when you create the task or from its page, and they are woken as soon as the builder's work is ready. Publishing a Polychat pull request review can also send its findings back to the task that opened the pull request.

## 1.8.0

### Minor Changes

- afe0236: Notes, Article Processor and Paperwork now live in Files instead of in their own apps.

  - **Notes write where they live.** The Note tile in Files opens a blank note straight in the editor that the Note Taker app used to have: sepia or plain, your font and size, dictation, tab audio, notes from a recording link and AI assist. Every note opens ready to edit, including notes Poly saves for you and notes in notebooks. A blank note you close without writing is thrown away.
  - **Note details are still there.** Metadata on a note shows its summary, topics, tags, type, sentiment and where it was captured from, plus word count and reading time. You can edit the details, or regenerate the summary. Details from your old notes come across with them.
  - **Reading settings in one place.** The Aa button sets the typeface, sepia or app-matching paper and a text size from 12 to 40px. It applies to every note you open.
  - **Quicker panels.** File info, Knowledge, and Reading or Framing (where they apply) have their own buttons beside Ask in the file viewer.
  - **Version history and comments on notes.** Each editing session keeps a version you can read and bring back from Version history. Notes take comments and threads like documents do, and in a project you can mention a teammate to pick one up.
  - **Safe across tabs.** If a note changes somewhere else while you are typing, Files tells you and lets you keep your edits or use the saved version.
  - **How it's framed, for anything you file.** Links and pasted text in Files can be checked for slant, tone, sourcing, loaded wording and what they leave out. This is the same check Discover uses. Ask Poly to analyse an article and it files the piece and reads its framing in one go.
  - **Make a report from a folder.** A folder's menu has Make a report, which writes a briefing, study guide, FAQ or post from the folder's files. The report lands in the folder as a document you can edit.
  - **Read as receipt, invoice or damage claim.** Any photo, PDF or text in Files can be read as a receipt, invoice or damage claim. Doubtful figures are flagged and the source text is highlighted where each value came from.
  - **Folders that read their own paperwork.** Set a folder's Read files as option and every file already in it, and every file added later, is read automatically, including files from connected syncs. The folder then shows a ledger with a running total, an Export CSV button and Save as sheet.
  - Your existing notes and article reports have moved into Files. Each article session becomes a folder holding its articles and its report. The Note Taker, Article Processor and Paperwork apps are gone from Apps.

- 810eff4: Work now runs on tasks instead of chats. Teammates manage the work between them: they assign each other, ask for review, escalate, raise cases and propose hires.

  - **Projects open on their tasks.** Each task has a key such as BIL-41, an owner, a priority, a due date and a thread. Switch between List, Board, Tree, Timeline and Triage views. Type a request into the box at the top and the project's lead routes it. Your old project conversations are now done tasks, with their history kept.
  - **One memory per workspace.** A teammate employed in a workspace keeps one working memory and one set of connection grants across all its projects, carried over from what it already knew in each project.
  - **Tasks run where their owner runs.** A task follows its teammate's model onto Polychat, the sandbox or one of your machines. If that place can't take it, such as a machine that's offline, a sandbox with no repository or a provider that isn't ready, the task waits and says why instead of failing part way. Machine tasks start by themselves when the machine checks in.
  - **Big tasks split into sub-tasks.** A teammate proposes how to break its task down, with owners and the order things must happen in. Once its manager or you accept that revision, the sub-tasks are created with their blockers and the ready ones start.
  - **Teammates hand work to each other.** A teammate can split a task into sub-tasks, assign them to other teammates, ask someone to review, block a task on the person who can unblock it, and escalate up its reporting line. Everything it does runs on the authority of the person responsible for it.
  - **The lead handles the team's questions first.** When a teammate gets stuck on a question or a failed run, its manager looks at it before you do. It answers what it can from the mission, the plan and earlier answers, sends work back to run again, and only comes to you with one combined request for what it genuinely can't know. Approvals and spending still come straight to you.
  - **Mention a teammate to wake it.** Write @name in a task thread and that teammate picks the task up. Teammates also wake when they're assigned work, asked to review or unblocked, and on their own heartbeat if you give them one.
  - **Team page.** See who reports to whom, where each teammate runs, how often it wakes and what it has spent this month. Heartbeat rails show when each teammate ran, what it is running now and where it got stuck.
  - **Budgets that brake.** Give each teammate a monthly budget. Inbox warns you at 80%, and at 100% the teammate pauses until you raise its cap.
  - **Hiring by proposal.** You or a teammate can propose a hire with a reason, a manager and a budget. Owners and admins approve or reject it in Inbox.
  - **Cases.** Problems found by people, by teammates or in imported issues land in a project's Triage, linked to the tasks that fix them. A case closes itself when those tasks are done.
  - **Channels and email can open cases.** Connect a Slack channel, Telegram chat or email address to a project and choose "Open a case in Triage". Each new thread becomes a case that records who wrote in, and follow-ups in the same thread join it. The teammate drafts a reply, and you read, edit and send it from the case.
  - **Standups.** Turn on a standup in project settings and pick the days, time and questions. Each standup is a task: you answer in Inbox from a draft built from your own activity, teammates answer from theirs, and the lead posts a summary, which can also go to a connected channel. Skip a day with one click, or pause standups until a date for holidays.
  - **Initiatives.** Set your workspace's mission and initiatives, link projects to them and watch progress add up from their tasks. Teammates see why their work matters when they run. The lead reviews the initiatives every week and can write you a daily brief, on the days and times you choose on its page.
  - **One Inbox.** Hires, budget warnings, standups, escalations, setup plans, approvals, teammates waiting on you and tasks handed to you sit in a single list, newest decisions first. Cases stay in Triage. My tasks lists everything you own or are responsible for across workspaces.
  - **Find tasks with ⌘K.** Search now finds tasks by key, such as BIL-41, or by what they're about.
  - **Unstick a task.** If a queued or running task stops moving, open it and choose "Send to the queue again" from its menu.
  - **Costs and Activity.** Each workspace shows spend by teammate, initiative, project and task for the period you pick, and a feed of everything people and teammates did. Usage and the audit log moved here from settings.
  - **Setup works with what you've connected.** The setup plan only uses services you've already connected, and gives each project read or read-and-write access as it needs. Anything else the lead thinks would help is listed as a suggestion you can connect in Plugins, never a task.
  - **New workspace starts with a lead.** Give the workspace a name, a mission, links the lead can read and a monthly budget. The lead proposes a setup plan covering projects, team, budgets, wake rules, standups and first tasks, and nothing starts until you approve it. If anything fails while the plan is applied, nothing it made is kept and the plan shows why. Existing workspaces can hire a lead from the Team page. Edit the plan yourself before approving it, or save a running team as a template and start the next workspace from it.
  - **Inbox on iPhone.** Approve hires and setup plans and answer standups from Inbox on iOS.

- 00f22ad: Workers AI Flux is now a realtime transcription provider. It runs Deepgram Flux on Cloudflare, needs no API key, and detects when you have finished speaking, so you can pick it for Live voice and dictation without any setup.

  The model picker in Live now lists only live models from providers that are ready, including the transcription providers (Workers AI, GreenPT, Cartesia, Mistral and ElevenLabs), which were missing before. Leaving Live puts back the chat model you had before.

  Verbatim's live line now streams from realtime transcription and builds as you speak, instead of refreshing every second. Each phrase is still checked word by word by Clef Omni once you pause.

### Patch Changes

- 24dd9d0: Teammates now send and reply from Agent Mail on their own. Agent Mail is the team's own inbox rather than yours, so sends no longer wait for your approval, and a lead setting up a workspace gives it write access wherever a project needs to email people.
- a8d0185: Sharing browsing from your Mac no longer reads every page you visit. Discover keeps the titles and links to learn what you're into, and pages are only read when Poly researches a topic or you ask about one.
- 701256c: Claude Code now runs as a proper session in the desktop app, like Codex: replies and steps stream in, tool use asks for your approval, and the conversation keeps its folder and session between messages. Both agents run with your own subscription login, and Polychat warns you when one is signed in with an API key that bills per token. Chats in Polychat on the web can now use the agents on your desktop with the same streaming and approvals. In Settings you can let your workspaces use your desktops, so Work tasks, teammate check-ins and lead routines run with Claude Code or Codex on members' machines instead of spending Polychat credits. Partner teammates work freely inside their workspace folder and only ask when they need to step outside it. Teammates working on someone's desktop can read and update tasks through Polychat, leave that person's own agent instructions out, and a desktop can work on up to three jobs at once. When a task is waiting for your approval, its page now offers Review request, and approving picks the agent up exactly where it paused.
- 0af6a2b: Discover researches the day's topics before it talks about them, and Reading keeps every useful link.

  - **Research first.** Before The Perch and today's episode are written, Poly reads the full articles behind each topic the edition covers, searches wider around the lead stories and writes a briefing: what happened, how it got here, why it matters, the different views and what comes next.
  - **Deeper conversations.** The Perch is now a ten minute conversation that goes deep on the two or three topics with the most to say, instead of a quick run through headlines. Neither The Perch nor the episode comments on scores, points or what an article does or doesn't say.
  - **Researching, then recording.** Asking for The Perch queues the research first, and the player shows Researching until the recording starts.
  - **Every useful link.** Reading no longer stops at six links or two per topic. After Poly's own picks it keeps every fresh link found for the day, with the topics the edition covers first, then the day's headlines and your services' feeds, and the same story only once.
  - **Research adds to Reading.** Pages Poly reads while researching a topic join Reading next to that topic's other links, unless an earlier edition already showed them.

- c6e3c59: A lead can now give its reports more budget when their work is worth it, up to what the workspace has left this month, and lower it when it isn't. Leads hear about a report nearing its cap before you do, so the 80% warning no longer lands in your Inbox for teammates that have a lead. Teammates paused at their budget also start again on their own at the start of a new month.
- 00f22ad: Live with GreenPT, Mistral, ElevenLabs and Workers AI connects again. Speech now reaches these providers and their transcripts come back while you talk, and ElevenLabs no longer reports an error when you stop. The Mistral voice agent is no longer blocked by the browser when it connects.
- b91402a: Workspace setup now tells you when the lead stops, for example when a model provider is out of credits, with a button to run it again instead of an endless "drafting". Approving a setup plan keeps the setup task finished, so it no longer reappears in Inbox for review, and budget warnings in Inbox show when the budget was reached rather than when the teammate was hired.
- c79e769: Tonight's story holds still. Tapping a story card in Worth a look makes its story once and plays the same one every time after, instead of writing a new one on each tap. If it didn't take, tapping again tries once more.

  The story also keeps to itself: it opens in its own player and no longer takes over the Wind down tile, which keeps your own session.

- 12ac959: YouTube links are now read from the video's timestamped transcript instead of the page around it, and the video plays right in the chat. Videos without captions are no longer padded out with page clutter: the assistant says it couldn't read them and still shows the video.
- Updated dependencies [0af6a2b]
- Updated dependencies [afe0236]
- Updated dependencies [701256c]
- Updated dependencies [c79e769]
- Updated dependencies [810eff4]
- Updated dependencies [00f22ad]
  - @ngriffin_uk/polychat-schemas@1.10.0
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.5
  - @ngriffin_uk/polychat-ai-prompts@0.6.0
  - @ngriffin_uk/polychat-ai-telemetry@0.3.0
  - @ngriffin_uk/polychat-utility-core@0.9.0
  - @ngriffin_uk/polychat-ai-providers@0.6.0
  - @ngriffin_uk/polychat-ai-models@0.3.4
  - @ngriffin_uk/polychat-ai-agents@0.4.4
  - @ngriffin_uk/polychat-ai-functions@0.3.4
  - @ngriffin_uk/polychat-ai-billing@0.3.4
  - @ngriffin_uk/polychat-ai-experiments@0.2.6
  - @ngriffin_uk/polychat-ai-workflows@0.2.5
  - @ngriffin_uk/polychat-ai-integrations@0.6.1
  - @ngriffin_uk/polychat-ai-model-providers@0.3.5
  - @ngriffin_uk/polychat-ai-sandbox@0.2.7
  - @ngriffin_uk/polychat-ai-skills@0.2.6
  - @ngriffin_uk/polychat-library-benchmarks@0.2.5
  - @ngriffin_uk/polychat-library-chat@1.3.3
  - @ngriffin_uk/polychat-library-flags@0.2.6
  - @ngriffin_uk/polychat-library-interactions@0.1.7
  - @ngriffin_uk/polychat-library-model-registry@0.3.5
  - @ngriffin_uk/polychat-library-sandbox@0.3.6
  - @ngriffin_uk/polychat-library-sites@0.3.5
  - @ngriffin_uk/polychat-library-tools@0.4.4
  - @ngriffin_uk/polychat-utility-server@0.6.1

## 1.7.0

### Minor Changes

- 5d70d5d: Everything you give Polychat is now read, filed and searched the same way, whichever door it came in by.

  - **See what Poly knows about a file.** Open any file and choose Knowledge to see where it came from, whether it is searchable yet, its summary and topics, which files it cites, repeats or was made from, and anything that failed with a button to read it again.
  - **Decide how each file is used.** Turn off Use in answers to keep a file without Poly or teammates quoting it, let followed pages remove themselves after a week, a month or three, and mark a file confidential so teammates never see it.
  - **Topics that file themselves.** New files are filed under topics and the people, places and projects they are about. Open a topic from a file's Knowledge panel to see everything filed under it.
  - **Follow a connected service, item by item.** In a project's Files, choose Follow, then A connected service, to follow a Notion database, Google Docs in Drive, a Gmail search, a Slack channel, GitHub issues, Linear issues or a Jira search. Each page, email, message or issue arrives as its own file, unchanged items are skipped, and anything removed upstream is archived.
  - **Search your knowledge bases too.** Connect Cloudflare AI Search or Amazon Bedrock Knowledge Bases in Plugins and Poly can search them alongside your files without copying them in. Project owners and admins can attach their connection to a project under Follow, How new files are read.
  - **Choose how new files are read.** Summaries, topics and related-file links can each be turned off for your library or a project under Follow, How new files are read.
  - **Finished work is findable.** Documents, decks and sheets Polychat made are searched alongside your sources, and search can be narrowed by kind, origin, topic, folder or date.
  - **Documents in global search.** Search now finds files in your library as well as chats and projects.
  - **Long files no longer slow anything down.** Very long files are kept in file storage and indexed in full, however long they are.
  - **Webhooks for knowledge.** Webhook endpoints can subscribe to files being filed, updated, removed or read through.

- 8f480ac: Memories are now always kept as documents you can read and edit, and Poly finds them the way it finds your files.

  - **One kind of memory.** Polychat's own memory keeps what it learns about you, and about each project, as documents under Files › Memory. The old one-line memories are gone, so Poly starts these documents fresh.
  - **Better recall.** Memories are searched by meaning and by exact words, and Poly gets back the passage that matters rather than a whole document.
  - **Quick notes, tidied later.** When a memory document is long or has just changed, new memories are added under Recently noted straight away and folded into the document a few minutes later.
  - **Your search index, your storage.** If you keep your search index in S3 Vectors or DynamoDB Vectors, it now holds your own files as well as your memories. Choose it under Settings › Knowledge.

### Patch Changes

- Updated dependencies [5d70d5d]
- Updated dependencies [8f480ac]
  - @ngriffin_uk/polychat-schemas@1.9.0
  - @ngriffin_uk/polychat-ai-integrations@0.6.0
  - @ngriffin_uk/polychat-library-policy@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.8.0
  - @ngriffin_uk/polychat-utility-server@0.6.0
  - @ngriffin_uk/polychat-ai-models@0.3.3
  - @ngriffin_uk/polychat-library-model-registry@0.3.4
  - @ngriffin_uk/polychat-library-sandbox@0.3.5
  - @ngriffin_uk/polychat-library-tools@0.4.3
  - @ngriffin_uk/polychat-ai-prompts@0.5.1
  - @ngriffin_uk/polychat-ai-agents@0.4.3
  - @ngriffin_uk/polychat-ai-billing@0.3.3
  - @ngriffin_uk/polychat-ai-experiments@0.2.5
  - @ngriffin_uk/polychat-ai-functions@0.3.3
  - @ngriffin_uk/polychat-ai-model-providers@0.3.4
  - @ngriffin_uk/polychat-ai-providers@0.5.2
  - @ngriffin_uk/polychat-ai-sandbox@0.2.6
  - @ngriffin_uk/polychat-ai-skills@0.2.5
  - @ngriffin_uk/polychat-ai-telemetry@0.2.5
  - @ngriffin_uk/polychat-library-benchmarks@0.2.4
  - @ngriffin_uk/polychat-library-chat@1.3.2
  - @ngriffin_uk/polychat-library-flags@0.2.5
  - @ngriffin_uk/polychat-library-interactions@0.1.6
  - @ngriffin_uk/polychat-library-sites@0.3.4
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.4
  - @ngriffin_uk/polychat-ai-workflows@0.2.4
  - @ngriffin_uk/polychat-library-tasks@0.2.4

## 1.6.0

### Minor Changes

- 11dabe3: See how the news is framed before you trust it.

  - **How it's framed.** A Discover read has a How it's framed button. It shows the article's slant and tone, who it relies on, any loaded wording (quoted exactly as written) and what it leaves out, plus a writing grade. It is kept with the article, so opening it again costs nothing.
  - **Compare the coverage.** A Discover topic with two or more articles that day can compare them: what every outlet agrees on, each outlet's angle, where they differ and what none of them mention. The comparison is filed in your Discover notebook.
  - **Article analysis speaks the same language.** Article analysis in Apps now uses the same framing check, so its reports describe framing and omissions rather than labelling pieces left or right.
  - Both count towards your monthly Discover budget and stop when it is spent.

- ed38a63: Listen to what you read.

  - **Listen.** Discover reads and text, web page and document files have a Listen button that reads them aloud in your narrator voice. It starts playing as soon as the first passage is ready and carries on while the rest are recorded. Once read, it plays again without recording anew unless the text changes.
  - **Share.** On iPhone, a read in Discover has a Share button for sending it to another app.

- 48eb3dc: Everything Polychat gathers from outside now lands in one knowledge base, and you can follow feeds and topics yourself.

  - **Follow feeds and topics.** Use the Follow tile in Files, yours or a project's, or the Follow tab when adding sources to a notebook. Pick an RSS or Atom feed, a news topic or a web topic, and new pages arrive as sources on a schedule. Followed items sit in the same place with Read now, Pause and Stop following.
  - **Pages are filed once.** Discover, notebook research, followed topics and stored page extracts share one copy of each page per personal library or project, so the same article is no longer read, summarised and indexed again for every feature.
  - **Your feeds come first.** Discover and topic syncs check the feeds you follow before searching the web, and only widen the search when nothing fresh turns up.
  - **Notebook syncs show their documents.** Documents synced from a connection into a personal notebook are no longer hidden.

- ed38a63: Wind down is no longer the same session every night.

  - **Tonight's pick.** Opening Wind down suggests one session from your day, last night's sleep and what you played recently, ready to start in one tap. It never suggests the same kind or sound two nights running.
  - **About your day.** Unwind names a few real things from today and sets them down. Turn off Mention my day when others can hear. Apple TV always leaves your day out.
  - **New kinds.** A slow story where nothing much happens, carried on over up to five nights; your Readwise highlights read back slowly; Park tomorrow, where what's on your mind comes back as things worth doing in the next edition; and Just the sound, with no voice at all. Sessions can now run to 30 minutes.
  - **Tonight's story in Worth a look.** Evening editions can offer a story on a topic you follow. It's only recorded when you tap it.
  - **Sound and voice.** One slider moves between the sound and the voice, and Sound after keeps the sound going for 15, 30 or 60 minutes after the voice ends. Pick the sound yourself (night, rain, sea, embers or aurora) or leave it to Poly. Sounds now crossfade as they loop and fade in and out when you play or pause.
  - **Animated scenes.** Each sound has its own slow scene, with tonight's real moon, on the web, iPhone and Apple TV.

### Patch Changes

- Updated dependencies [ce66ee9]
- Updated dependencies [11dabe3]
- Updated dependencies [ed38a63]
- Updated dependencies [48eb3dc]
- Updated dependencies [ed38a63]
  - @ngriffin_uk/polychat-schemas@1.8.0
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.3
  - @ngriffin_uk/polychat-ai-prompts@0.5.0
  - @ngriffin_uk/polychat-utility-server@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.7.0
  - @ngriffin_uk/polychat-ai-agents@0.4.2
  - @ngriffin_uk/polychat-ai-functions@0.3.2
  - @ngriffin_uk/polychat-ai-providers@0.5.1
  - @ngriffin_uk/polychat-ai-billing@0.3.2
  - @ngriffin_uk/polychat-ai-integrations@0.5.1
  - @ngriffin_uk/polychat-ai-model-providers@0.3.3
  - @ngriffin_uk/polychat-ai-models@0.3.2
  - @ngriffin_uk/polychat-ai-telemetry@0.2.4
  - @ngriffin_uk/polychat-ai-workflows@0.2.3
  - @ngriffin_uk/polychat-library-benchmarks@0.2.3
  - @ngriffin_uk/polychat-library-sandbox@0.3.4
  - @ngriffin_uk/polychat-library-tasks@0.2.3
  - @ngriffin_uk/polychat-library-tools@0.4.2
  - @ngriffin_uk/polychat-ai-experiments@0.2.4
  - @ngriffin_uk/polychat-ai-sandbox@0.2.5
  - @ngriffin_uk/polychat-ai-skills@0.2.4
  - @ngriffin_uk/polychat-library-chat@1.3.1
  - @ngriffin_uk/polychat-library-flags@0.2.4
  - @ngriffin_uk/polychat-library-interactions@0.1.5
  - @ngriffin_uk/polychat-library-model-registry@0.3.3
  - @ngriffin_uk/polychat-library-sites@0.3.3

## 1.5.1

### Patch Changes

- 7c43bd8: The desktop app now shows Discover covers and episode artwork, plays episode and wind-down audio, and opens files in the viewer. Check for updates now finds new releases instead of saying it couldn't fetch them.
- 6db0566: Discover's Reading links stay recent and local, and the evening edition keeps the morning's media.

  - **Reading is news only.** Topics with no news today no longer fill up with encyclopaedia pages, band homepages or streaming links. Discover looks back a week before giving up, and leaves out anything older than that or without a date.
  - **A short list of top reads.** Reading holds up to six links, at most two per topic, newest first, with the same story only once even when it turns up on another site or with tracking on the link.
  - **Nothing you've already opened.** Pages from your browser shape what Discover looks for but never appear as reads, and the evening edition doesn't repeat the morning's links.
  - **Closer to home.** Searches use your country and English, picked up the next time you save Discover settings.
  - **Evening keeps the morning.** Today's episode, The Perch and Your week carry over to the evening edition instead of showing as not made yet.
  - **No more "a year ago" cards.** From before now brings back flashcards you missed and links you saved, and never resurfaces archived chats.

- e69d886: Fewer needless approval prompts, and Discover chats that survive a reload.

  - **Reads and drafts no longer ask.** Reading a page you linked, saving a note or anything else that stays in your own space now just runs. The second check on whether a call matches what you asked is kept for calls that change shared state, send, spend or delete.
  - **Discover chats stay with their item.** Each item in For you or Reading keeps its own conversation, so reloading, switching items or opening it on your phone brings the chat back, and Poly sees the item you asked about rather than the whole edition.

- 6db0566: Routine runs no longer crowd your recent chats.

  - **Teammate routines report home.** Scheduled runs a teammate does for you, Discover editions included, stay out of Recent. Catch up from the teammate's home, where each run leaves a summary and an Open result link, or find a run through search.
  - **Runs you touch come back.** Reply in a run, or have one wait on your approval or input, and it shows in Recent like any other chat.

- Updated dependencies [6db0566]
- Updated dependencies [e69d886]
  - @ngriffin_uk/polychat-utility-core@0.6.1
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.2
  - @ngriffin_uk/polychat-library-chat@1.3.0
  - @ngriffin_uk/polychat-schemas@1.7.0

## 1.5.0

### Minor Changes

- 187afde: Discover gathers before it writes, and Poly reads your own services without asking.

  - **A Discover notebook.** Before each morning Poly reads your connected services and researches every topic you follow into a notebook called Discover: one document per service and a dated research document per topic. The morning edition is written from those documents, so a slow or broken service never stops the edition. Open the notebook to see what Discover knows.
  - **Every connected service counts.** Discover now picks from the whole connector catalogue by what you have connected: Last.fm, Readwise, Hardcover, Audiobookshelf, Trakt, Marquee, YouTube, Raindrop, DEV, Oura, Google Calendar or Outlook, Gmail or Outlook newsletters, Google Tasks, Todoist or TickTick, Linear, GitHub, Fathom, WakaTime, OpenWeather, Google Photos, NASA and Artificial Analysis. Where two services cover the same thing, the first connected one is used. Each service shows when it was last read, or why it could not be, in Discover settings, where you can also set where you are for weather.
  - **Marquee.** Connect [Marquee](https://marquee.pashi.app) with an API token under Plugins. Poly can read your shelf, what is on tonight and the week ahead, search the catalogue, and, with your approval, save to your shelf or follow a name.
  - **No more approvals for reading your own accounts.** Poly, in your personal space, reads your connected accounts without a separate grant or an approval. Scheduled runs never create approvals; an operation that would need one is left out with a note instead of stalling the run.
  - **Last.fm and Trakt remember who you are.** Both connectors now take your username alongside the key, so Discover and Poly no longer have to ask.
  - **Interests are researched overnight.** Discover works out three to five interests from what you have been doing, favouring what you do outside Polychat over chats about it, and researches each one before the morning, so every interest has fresh reading on day one.
  - **More kinds of card.** Episodes airing, releases and gigs appear under Coming up; videos and podcast episodes under Watching and listening; newsletters worth a minute under Reading with the sender named. Each opens a chat with the right first step, such as adding an event to your calendar.
  - **An evening edition.** Turn it on in Discover settings for a second, shorter edition at 19:00 that looks at tomorrow. It never makes an episode or a Perch.
  - **Poly knows your week.** Poly's own thread and its daily look around read what Discover gathered, so Poly can be specific about what you have been listening to, reading and watching without re-reading your services.
  - **File things in a notebook from anywhere.** Ask Poly to put a page, a note or some files in a notebook by name, and it will, creating the notebook only when you ask.
  - **Send Studio work on.** A finished report, deck or table in a notebook's Studio has a Send menu for Google Docs, Google Slides, Google Sheets and DEV when they are connected. Each send runs through the notebook chat and asks before it writes.
  - **Marquee records what you watch.** Tell Poly what you watched, are watching or want to see, with a rating and your thoughts, and it saves that to your Marquee shelf after you approve. Connectors without live discovery, such as Marquee, Last.fm and Trakt, now tell Poly their operations and fields instead of failing.
  - **A real feed.** Discover now reads the day's headlines for where you are and, when Reddit is connected, the best posts from your communities. Every interest is researched from the news of the last three days, with the publisher and date kept. Poly's picks lead the edition, and up to three stories per interest and from Reddit fill the Reading section beneath them, never repeating a link you have already seen. Your recent chats only shape the edition when nothing else is known about you yet.
  - **Discover reads the articles, not just the headlines.** Each page the overnight research finds is read in full and filed in the Discover notebook, and the edition is written from what the pages actually say, in plain prose rather than page markup. Opening a read card talks to the filed article, so Poly can give you the gist or the other side without fetching anything, and cards show the site's icon. Newsletters and Reddit posts carry their text too, so a card can tell you what happened rather than that something did.
  - **The Perch and Your week talk about the things, not about their notes.** The round-up now has the full text of the articles behind the day's reading and spends its time on what they report; Your week is built from what your documents, notebooks and chats actually contain, so it can say what you worked out rather than what it was not told.
  - **Episodes finish.** Chapters are now written and voiced one after another instead of all at once, so a later chapter no longer loses its save to an earlier one and sits on Queued. Your week shows its cover on the shelf and sits beside The Perch.
  - **Episode chapters say what they are about.** The chapter list shows what each chapter covers rather than the illustrator's notes, and Your week leaves out generated files it cannot describe.
  - **An edition is never lost to one bad link.** A page the feed cannot show as a card, such as a plain http address, is left out rather than making the whole edition unreadable, and an edition is checked before it is saved so a problem names the exact card.
  - **Failures say why.** A service that answers with an error, including a rate limit, is recorded as a failed read with the reason, and a connector that cannot be reached says what went wrong.
  - **Discover documents explain themselves.** Each service's document in the Discover notebook now reads as a page: when it was read and what was found. A service that could not be read says why. YouTube is read as your subscriptions and recent likes rather than your own uploads.
  - **Fixes.** The first edition after enabling Discover now gathers from your services before it is written, instead of being composed from recent chat titles alone. The Perch's captions follow the audio instead of jumping to the end, and loading a skill with a leading slash in its path no longer fails.

- d2905a6: Discover on the iPhone now does what it does on the web.

  - **Episodes pick up where you left off, on any device.** Where you stopped in an episode is saved to your account, so the web and the phone both resume there. Watching on the phone now counts towards tomorrow's episode being made ahead of time.
  - **Playback keeps going when you close the player.** The Perch, episodes, Your week and Wind down keep playing while you read other cards. A bar at the bottom of Home shows what is playing, with play, pause and stop.
  - **Ask about a card without leaving Home.** Asking Poly about a card opens the chat over Home, grounded in the article Discover already read, or the edition when there is no article.
  - **Save and follow from the phone.** Save a card to keep its edition past the two-week tidy, and follow a topic from its card.
  - **Earlier editions.** Home lists the last fortnight of editions, morning and evening, so yesterday's reading and this morning's edition are a tap away after the evening one arrives.
  - **What Poly is up to.** Home shows what needs you, what Poly is working on and what it has noted, and links from widgets and the Apple TV open the Perch, an episode or a card directly.
  - **Usage.** Notebook guides, Studio drafts and podcast scripts now count towards your usage like every other model call.
  - **Narration timing.** Video overviews and episodes time their pictures to the measured length of each narrated scene, so pictures change with the voice rather than drifting.

- 0fe409a: Folders in Files can now hold things Polychat made, not just your files and notes. Use Add to folder on any result, episode or document.

  - Discover files its episodes into a Discover episodes folder, and its research and service notes into a Discover research folder. Episodes you already have go into the folder when it is first made.
  - Your week episodes get their own Your week podcast show, as The Perch already does.
  - The research note behind a podcast episode is filed in the same show as the episode.

- 0fe409a: The desktop app can share what you do on your Mac with Discover and Poly.

  - **Choose what to share.** Open Profile, then Mac activity, in the desktop app and switch on any of: browsing in Helium, Chrome, Brave, Arc, Edge, Vivaldi or Chromium; Claude Code and Codex sessions; time in the apps you use; and what Apple Music or Spotify played. Everything starts off.
  - **Summaries leave, files don't.** The Mac reads history and transcripts itself and sends summaries, never the files: short lines such as a site with your visit count and time spent, or a project with its session title and prompt count. Searches and window titles each have their own switch.
  - **Discover knows what you read and worked on.** With "Include the pages you read" on, the Mac also sends the pages you spent longest on, and Discover reads the public ones so the edition can say what they were about rather than only naming them. With "Include what each session was about" on, each Claude Code or Codex session carries your first and latest prompt and the agent's last reply.
  - **Pause from the menu bar.** The Poly menu says what's being shared and lets you pause for an hour, until tomorrow or until you resume. Anything you did while paused is never sent, even after you resume.
  - **See exactly what was sent.** The settings tab shows the last send line by line. Mark any site, app or project as never shared, or forget everything this Mac sent.
  - **Discover and Poly use it straight away.** Each source appears in the Discover notebook as a document for your Mac, so morning editions and Poly's sense of your week include it. Switch a Mac source off in Discover settings to stop using it there.

- e0ca7c6: Memories are kept as whole documents, and what Polychat gathers is summarised rather than pasted.

  - **One document per subject.** When Polychat remembers something with document memory, it files it into the memory document for that subject, or starts a new one, instead of adding a line to a single list. The whole document is rewritten each time: what to remember, why, and how it should shape future answers, with links to related memories. A newer fact replaces the one it contradicts.
  - **Memories say what they hold.** Each memory document has a one-line description and a kind: about you, how to work with you, ongoing work, or where to find things. Poly picks memories by those descriptions, and you can see them under File info.
  - **Summaries for gathered reading.** Pages Discover reads and the browsing your Mac shares are recorded with a summary of what each page says and its key points, rather than its opening lines. Discover keeps the whole page in its notebook. Documents also get a summary when they are added or change, so when a notebook is too big to read in full, guides, Studio and episodes get a summary of every source instead of only the first few.
  - **Service documents are easier to read.** Each service's document in the Discover notebook lists what was found without the raw response underneath.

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

- 0fe409a: Activity shared from your Mac now keeps a week of days, so Poly can answer what you were doing on Tuesday. Your recent searches lead what Poly sees, Discover stops suggesting pages you have already opened, and activity from a Mac that has gone quiet stops counting after a few days. The desktop app now sends once an hour.
- Updated dependencies [187afde]
- Updated dependencies [d2905a6]
- Updated dependencies [0fe409a]
- Updated dependencies [0fe409a]
- Updated dependencies [e0ca7c6]
- Updated dependencies [e0ca7c6]
- Updated dependencies [187afde]
  - @ngriffin_uk/polychat-schemas@1.6.0
  - @ngriffin_uk/polychat-ai-integrations@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.6.0
  - @ngriffin_uk/polychat-utility-server@0.4.0
  - @ngriffin_uk/polychat-ai-providers@0.5.0
  - @ngriffin_uk/polychat-ai-agents@0.4.1
  - @ngriffin_uk/polychat-ai-billing@0.3.1
  - @ngriffin_uk/polychat-ai-experiments@0.2.3
  - @ngriffin_uk/polychat-ai-functions@0.3.1
  - @ngriffin_uk/polychat-ai-model-providers@0.3.2
  - @ngriffin_uk/polychat-ai-prompts@0.4.1
  - @ngriffin_uk/polychat-ai-sandbox@0.2.4
  - @ngriffin_uk/polychat-ai-skills@0.2.3
  - @ngriffin_uk/polychat-ai-telemetry@0.2.3
  - @ngriffin_uk/polychat-library-benchmarks@0.2.2
  - @ngriffin_uk/polychat-library-chat@1.2.1
  - @ngriffin_uk/polychat-library-flags@0.2.3
  - @ngriffin_uk/polychat-library-interactions@0.1.4
  - @ngriffin_uk/polychat-library-model-registry@0.3.2
  - @ngriffin_uk/polychat-library-sandbox@0.3.3
  - @ngriffin_uk/polychat-library-sites@0.3.2
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.1
  - @ngriffin_uk/polychat-library-tools@0.4.1
  - @ngriffin_uk/polychat-ai-models@0.3.1
  - @ngriffin_uk/polychat-ai-workflows@0.2.2
  - @ngriffin_uk/polychat-library-tasks@0.2.2

## 1.4.0

### Minor Changes

- 8b2929f: Confirm your date of birth before your first message.

  - **Asked once, at the right moment.** The first time you send a message, signed in or not, on the web, desktop or iPhone, Polychat asks for your date of birth. It keeps only whether you meet the minimum age of 18, never the date, and the answer can't be changed later.
  - **Skip if you're just looking.** Skip the question and you can keep browsing, but you can't send messages until you answer it. Polychat asks again the next time you try to send one.
  - **Why we ask.** A new page at `/age-check` explains why we ask, what we keep and your rights in the UK and EU. The Terms of Service and Privacy Policy now say plainly that Polychat is for people aged 18 or over.
  - **Same rule on the API.** Creating a response, sending input to one and calling chat completions all return 403 until the age check is done, for API keys and anonymous sessions alike. Read or record it with `GET` and `POST /auth/age`.
  - **Self-hosting.** Set `AGE_GATE_ENABLED` to `false` in your Worker vars to turn the check off completely.

- 8b965f6: Polychat now speaks in the best voice your account can reach. Read-aloud, the speech tool, podcasts and video overviews all pick the highest-rated speech model you have access to, ranked by the Artificial Analysis text-to-speech arena. Add an ElevenLabs, Cartesia, Mistral or Amazon Polly key and your audio upgrades on its own.

  - New speech models: ElevenLabs Eleven v4, v4 Turbo, v3, Multilingual v2 and Flash v2.5, Cartesia Sonic 3.6, Mistral Voxtral 3 TTS and Amazon Polly Generative.
  - Audio settings now separate the provider, the model and the voice. Leave the provider on Automatic, or pick one and choose a model and voice from its list.
  - Podcasts use distinct host and guest voices on every provider, and video overviews use a narrator voice.
  - Notebook guides, Studio outputs and podcast scripts now use the medium model tier on your keys rather than the cheapest background model.

- 91c7d3d: Choose what Polychat can reach for on its own.

  - **Capabilities settings.** A new Capabilities section in Customise Chat has switches for web search and for documents and connected apps. Turn one off and Polychat stops using it by itself, including deep research for web search. Tools you pick in the composer, or that a project, teammate or recipe sets up, still work.
  - **Chat history means chat history.** Searching your earlier chats now follows the chat history switch in Memories. Turn it on if you want Polychat to look back through your previous conversations.

- 7accf45: Pull typed values out of text and images with Cloudflare's Clairic.

  - **Extraction models.** Clairic joins the catalogue as the first extraction model. Give it some text, or up to four images, and a list of named fields, and it returns each one as the type you asked for: a span of the text, a number, a date, a duration, a list, or an estimate or forecast with an 80% range. Anything the input does not say comes back empty with a best guess, never made up.
  - **`POST /extractions`.** Send `state`, `fields` and optional `images` and `reference_date`. Every scalar answer carries `confidence` and `p_null`, so you can decide in code which values to trust.
  - **Extract values tool.** Chat, Poly and automations can call `extract_values` to read order numbers, totals and dates from an email or invoice in one fast call, then hand the values to `decide`.
  - **Paperwork.** A new app for receipts, invoices and damage claims. Drop in photos or paste text, and each figure comes back with a confidence, the source highlighted where it was found, a running total and a CSV export.

- 911642e: Clearer setup for plugins that connect with an API key.

  - **Callback URL.** The connect dialog shows a callback URL you can copy. If the provider asks for a callback or redirect URL when you create the key, paste this one in.
  - **One box per credential.** Plugins that need more than one value now ask for each separately. Podcast Index asks for its API key and API secret, and Audiobookshelf for its server address and API token, so there's no need to join them with a colon or bar yourself.

- bf39c94: Poly can now make slide decks and spreadsheets, not just documents. Ask for a deck or a sheet and it lands in Files, where you can flip through the slides, switch between tables, revise it in conversation and download it as Markdown or CSV. Spreadsheet downloads are safe to open, since text that looks like a formula is kept as text.

  Research now checks your own Sources and synced accounts alongside the web, and shows what it found from them beside the report. Your passages stay with Polychat and are never sent to the research provider.

- b3e3ea2: Poly can now work inside folders you grant on Polychat Desktop. Grant a folder in the desktop app and any chat or teammate can list, search, read and write files there with the new desktop tools, as long as the desktop is online. Reads happen without ceremony; writes go through the usual approval and autonomy rules, and nothing outside a granted folder is reachable.
- 1fe4222: Discover gathers before it writes, and Poly reads your own services without asking.

  - **A Discover notebook.** Before each morning Poly reads your connected services and researches every topic you follow into a notebook called Discover: one document per service and a dated research document per topic. The morning edition is written from those documents, so a slow or broken service never stops the edition. Open the notebook to see what Discover knows.
  - **Every connected service counts.** Discover now picks from the whole connector catalogue by what you have connected: Last.fm, Readwise, Hardcover, Audiobookshelf, Trakt, Marquee, YouTube, Raindrop, DEV, Oura, Google Calendar or Outlook, Gmail or Outlook newsletters, Google Tasks, Todoist or TickTick, Linear, GitHub, Fathom, WakaTime, OpenWeather, Google Photos, NASA and Artificial Analysis. Where two services cover the same thing, the first connected one is used. Each service shows when it was last read, or why it could not be, in Discover settings, where you can also set where you are for weather.
  - **Marquee.** Connect [Marquee](https://marquee.pashi.app) with an API token under Plugins. Poly can read your shelf, what is on tonight and the week ahead, search the catalogue, and, with your approval, save to your shelf or follow a name.
  - **No more approvals for reading your own accounts.** Poly, in your personal space, reads your connected accounts without a separate grant or an approval. Scheduled runs never create approvals; an operation that would need one is left out with a note instead of stalling the run.
  - **Last.fm and Trakt remember who you are.** Both connectors now take your username alongside the key, so Discover and Poly no longer have to ask.
  - **Interests are researched overnight.** Discover works out three to five interests from what you have been doing, favouring what you do outside Polychat over chats about it, and researches each one before the morning, so every interest has fresh reading on day one.
  - **More kinds of card.** Episodes airing, releases and gigs appear under Coming up; videos and podcast episodes under Watching and listening; newsletters worth a minute under Reading with the sender named. Each opens a chat with the right first step, such as adding an event to your calendar.
  - **An evening edition.** Turn it on in Discover settings for a second, shorter edition at 19:00 that looks at tomorrow. It never makes an episode or a Perch.
  - **Poly knows your week.** Poly's own thread and its daily look around read what Discover gathered, so Poly can be specific about what you have been listening to, reading and watching without re-reading your services.
  - **File things in a notebook from anywhere.** Ask Poly to put a page, a note or some files in a notebook by name, and it will, creating the notebook only when you ask.
  - **Send Studio work on.** A finished report, deck or table in a notebook's Studio has a Send menu for Google Docs, Google Slides, Google Sheets and DEV when they are connected. Each send runs through the notebook chat and asks before it writes.
  - **Marquee records what you watch.** Tell Poly what you watched, are watching or want to see, with a rating and your thoughts, and it saves that to your Marquee shelf after you approve. Connectors without live discovery, such as Marquee, Last.fm and Trakt, now tell Poly their operations and fields instead of failing.
  - **A real feed.** Discover now reads the day's headlines for where you are, the front page of Hacker News, and, when Reddit is connected, the best posts from your communities. Every interest is researched from the news of the last three days, with the publisher and date kept. Poly's picks lead the edition, and up to three stories per interest, Reddit and Hacker News fill the Reading section beneath them, never repeating a link you have already seen. Your recent chats only shape the edition when nothing else is known about you yet.
  - **Discover documents explain themselves.** Each service's document in the Discover notebook now reads as a page: when it was read, what was found, and the raw result underneath. A service that could not be read says why. YouTube is read as your subscriptions and recent likes rather than your own uploads.
  - **Fixes.** The first edition after enabling Discover now gathers from your services before it is written, instead of being composed from recent chat titles alone. The Perch's captions follow the audio instead of jumping to the end, and loading a skill with a leading slash in its path no longer fails.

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

- 6980de8: Teammates now check what they are about to do before doing it, and skills are scanned before they go live.

  - **Intent check on real effects.** Before a routine, channel reply, delegation or handoff sends a message, spends money, deletes something, handles a credential or exports data, a second check compares the call, where it lands and who started the run against what you asked for. A call that does not follow from the request, or reaches a recipient or system you never named, waits for your approval with the reason attached.
  - **Connector and MCP calls say what they do.** A connector operation or an MCP tool is classed from the flags its vendor publishes: a read-only tool runs as a read, a tool that deletes or overwrites is treated as destructive and always asks, and anything unflagged stays a write. Dry runs draft the destructive ones instead of running them.
  - **Skill scanning.** Promoting a draft skill or importing one from another scope scans it first. Instructions that try to override the assistant, hide text, act without telling you, move credentials or private data out, embed a secret or point at a private address keep the draft but block it from going live, with each problem named.

- abf8eb7: A rebuilt iPhone app, and approvals that go back together.

  - **Four tabs on iPhone.** Home shows your Discover edition, morning or evening, with the brief, topics, links and the episode, The Perch, your week and wind down, each with its real status and artwork. Chats has a Chat and Work toggle for your own conversations and your projects. Attention gathers approvals, questions, reviews, your inbox and background tasks, with a badge on the app icon. Settings covers your account, default model, Discover, Apple Health and notifications.
  - **Replies stream properly on iPhone.** Text arrives as it is written, each step of a reply that uses tools shows in order, chats open at the latest message, and headings, lists, quotes, code and tables render the way they do on the web.
  - **iPhone keeps up with your other devices.** Conversations, running work and Attention update live when something changes on the web or desktop.
  - **Widgets show what's happening.** The Today, Attention and Poly widgets come in small, medium and large sizes and on the Lock Screen, with the latest edition, what's waiting on you and what Poly is working on.
  - **Approvals arrive as one set.** When Poly asks for several approvals at once, decide each one (or approve or reject the rest in one go) and Polychat sends every decision together once the set is complete, so Poly carries on with all of them rather than one at a time. This works on the web, desktop and iPhone.
  - **Voice and Apple Health from iPhone.** Dictation and the Apple Health switch work again from the app.

- 7b5038c: The desktop app can share what you do on your Mac with Discover and Poly.

  - **Choose what to share.** Open Profile, then Mac activity, in the desktop app and switch on any of: browsing in Helium, Chrome, Brave, Arc, Edge, Vivaldi or Chromium; Claude Code and Codex sessions; time in the apps you use; and what Apple Music or Spotify played. Everything starts off.
  - **Lines leave, files don't.** The Mac reads history and transcripts itself and sends only short summary lines, such as a site with your visit count and time spent, or a project with its session title and prompt count. Page titles, searches, window titles and first prompts each have their own switch.
  - **Pause from the menu bar.** The Poly menu says what's being shared and lets you pause for an hour, until tomorrow or until you resume. Anything you did while paused is never sent, even after you resume.
  - **See exactly what was sent.** The settings tab shows the last send line by line. Mark any site, app or project as never shared, or forget everything this Mac sent.
  - **Discover and Poly use it straight away.** Each source appears in the Discover notebook as a document for your Mac, so morning editions and Poly's sense of your week include it. Switch a Mac source off in Discover settings to stop using it there.

- 80fee8e: MCP tools can now show their own interface in a conversation, and Polychat can be used as a tool from other assistants.

  - **Apps inside the chat.** When a connected MCP integration ships an interface for a tool (the MCP Apps extension), Polychat renders it in the reply in a sandboxed frame: pickers, tables, small dashboards. The app can refresh its own data through read-only tools; anything that would change something still goes through the conversation so it can ask you first.
  - **Polychat as an MCP server.** Point Claude, ChatGPT, Codex or any MCP client at the /mcp endpoint with a Polychat API key and it can run the same tools you can run in Polychat, and ask any of your teammates to take on a job. Anything that needs approval waits for you in Polychat.

- 8b965f6: Conversation groups are now notebooks. Click a notebook's name in the sidebar to open it: your sources on the left, the chat in the middle and Studio on the right. Every chat in a notebook answers from the sources you tick, names the source behind each claim, and can search the notebook's earlier chats too.

  - Add sources from Files, uploads, web pages or pasted text, or search the web from the notebook. Fast research finds pages to pick from; deep research writes a report in the background and brings back the pages it cites.
  - Studio makes audio overviews, slide decks, video overviews, mind maps, reports, flashcards, quizzes, infographics and data tables from the ticked sources. The pencil on each tile lets you choose the format, length, style, language and focus.
  - Flashcards and quizzes remember how you got on. Click any topic in a mind map to ask about it.
  - Save any reply as a note, and turn a note into a source when you want chats to read it.
  - Configure a notebook to answer as a learning guide or a persona of your own, at the length you like, from its sources only or with the web as well.

- 0a57f73: Open any file and ask about it.

  - **One viewer for every file.** Documents, sources, recordings, images and memories all open in the same viewer. The title menu holds file info, version history, share links and every conversation about the file. Files opened from a chat, a run or a task open on top of where you were.
  - **Ask about this file.** The viewer has its own conversation. Polychat reads the file fresh on every turn, can revise a document as a new revision you can restore, and keeps the conversation with the file so you can pick it up later.
  - **Poly knows the page you are on.** Each place has a guide Poly reads whenever you ask it something there, and a fresh Poly conversation opens with that guide and a few starters. Your first chat opens with the guide to conversations.
  - **API.** Pass `conversation.subject` with `{ type, id }` when creating a response to start a conversation about a source, output or memory, and list them with `GET /conversations?subject_type=&subject_id=`. `GET /skills/guides` returns each place's guide.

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

- 91c7d3d: Choose how the assistant responds without writing a prompt.

  - **Style controls.** Personalised responses now has dropdowns for base style and tone (Professional, Friendly, Candid, Quirky, Efficient, Nerdy or Cynical), warmth, enthusiasm, emoji, and headers and lists. Leave any on Default to keep the assistant's usual behaviour.
  - **Custom instructions on top.** Your own traits and preferences sit below the controls and are added to the style you pick, so you can choose a tone and still add anything the controls do not cover. Instructions you have already written carry on working unchanged.

- 7b36da1: Sources is now where your media lives. Files' Given tab is renamed Sources and gains Podcasts, Image Studio and Replicate alongside the library.

  - Upload images, audio and video straight into Sources. Open any audio or video source to play it, transcribe it, write notes with decisions and action items, and make cover art. The transcript becomes searchable, so recordings work as grounding like any other source. This replaces the Recording Processor app.
  - Image Studio, sketch-to-painting and Replicate runs now save what they make into Sources, where it can be reused as material. They have moved out of Apps and the Canvas sidebar item into Files › Sources.
  - Make podcasts from your sources: pick sources, a format (deep dive, brief, debate or critique) and a length, and two hosts talk it through. Each episode lands in Sources with its audio, transcript, show notes and cover.
  - Group episodes into shows and create a private RSS feed link to subscribe in any podcast app. Making a new link turns off the old one.
  - Ask Poly or a teammate to make an episode with the new podcast tool, or install the Podcast Briefing recipe to get a fresh episode on your topics or Sources on a schedule.

- 80fee8e: Your teammates can now be reached by other agents over Agent2Agent. Each teammate has an agent card at `/a2a/teammates/<id>/.well-known/agent-card.json`, and any A2A client holding your Polychat API key can send it work, stream its progress, check on a task later or cancel it. The teammate works in its own conversation and still asks you in Polychat before anything that sends, spends or deletes.
- 7a9f872: Teammates and routines now show what they cost and can be given a monthly budget.

  - **Spend on the teammate page.** A teammate's card shows the credits its runs have used this month, and the working context has a Spend section with the same figure against its cap.
  - **Monthly caps.** Set a cap in credits on a teammate's working context or on a routine. Once the month's spend reaches it, new runs are refused with a note saying why, a routine over its cap pauses itself with the reason shown, and everything resumes when the month resets or you raise the cap.
  - **Runs remember their routine.** Each run records which routine started it, so routine spend is exact rather than estimated.

- 7accf45: Mistral speech now runs on Voxtral 3, with a hosted voice agent for Live.

  - **Transcription.** Mistral transcription uses Voxtral Mini Transcribe 3, and you can pick Voxtral Small Transcribe 3 in Settings for higher accuracy. It detects the spoken language rather than assuming English, and timed transcripts now label who said what.
  - **Custom vocabulary.** Add names, acronyms and jargon under Settings → Audio, one per line, and Mistral transcription, live transcription and the voice agent will listen out for them.
  - **Live transcription.** Mistral live transcription uses Voxtral Mini Transcribe Realtime 3. Notes labels each speaker as they talk, and Live conversations use Mistral's own end-of-turn detection, so a thoughtful pause no longer cuts you off.
  - **Mistral Voice Agent.** Pick Mistral Voice in Live for a hosted Voxtral 3 agent that listens, searches the web when it needs to and answers aloud. It uses your Mistral key or the platform one, and you can interrupt it mid-sentence.
  - **Speech.** Mistral speech uses Voxtral TTS 3 with its new preset voices in over 20 languages. The default is Mary (English, UK). Choose how expressive the delivery is under Settings → Audio.
  - **Your voices.** Save a voice from an MP3 or WAV recording under Settings → Audio and use it for speech. Only you can use your saved voices, and you need to confirm the voice is yours or you have permission. The API offers the same through `/audio/voices`, and `/audio/speech` accepts `expressiveness`.

- d7716ff: Polychat on Apple Watch and Apple TV, and notifications you can act on.

  - **Approve from the notification.** Task approvals arrive with Approve and Decline buttons, single questions take a typed or dictated answer, and Poly's updates take a reply, all without opening the app. They work on the Lock Screen and on Apple Watch, and approvals and questions break through Focus as time-sensitive.
  - **Poly on your wrist.** The Apple Watch app lists what needs you and what Poly is working on, approves or declines tasks and runs, answers single questions, and asks Poly anything by dictation, with the answer read aloud if you like. Sign in with one tap from a nearby iPhone, or with a code at polychat.app/device.
  - **Complications.** Put a count of what needs you, or Poly's status and next item, on any watch face. The Poly Live Activity also shows in the watch's Smart Stack.
  - **Wind down on the watch.** Play today's Discover wind down, or record a new breathing, body scan or unwind session, through AirPods with each step on screen and a tap on the wrist as it moves on. Time spent listening is saved to Apple Health as mindful minutes.
  - **Discover on Apple TV.** Today's edition, the episode with its pictures and captions full screen, wind down and every card, with the day's picks on the Top Shelf. Sign in by scanning a code with your phone. An Apple TV gets a Discover-only key, so your chats, projects and files stay out of reach, and you can revoke it from Profile.
  - **AirPlay episodes.** Episodes and wind downs show in Now Playing on the Lock Screen, Control Center and Apple Watch. Send them to an Apple TV with the AirPlay button and the current picture comes along, or mirror your screen for the full picture with captions.

### Patch Changes

- abf8eb7: Polychat keeps you signed in while you use it.

  - **Sessions renew as you go.** Signing in used to last seven days from the moment you signed in, however much you used Polychat in between. A session now extends itself each day you use it on the web or the desktop app, and only lapses after a week away.
  - **The desktop app no longer signs you out in the background.** Waking the Mac with no connection, or a brief network drop, used to leave the app looking signed out. It now waits for the connection and carries on, and only shows the sign-in screen when your session has actually ended. Signing in again reuses the session the app already holds before asking you to go through the browser.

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
  - @ngriffin_uk/polychat-ai-providers@0.4.0
  - @ngriffin_uk/polychat-ai-functions@0.3.0
  - @ngriffin_uk/polychat-library-tools@0.4.0
  - @ngriffin_uk/polychat-library-policy@0.4.0
  - @ngriffin_uk/polychat-ai-billing@0.3.0
  - @ngriffin_uk/polychat-ai-integrations@0.4.0
  - @ngriffin_uk/polychat-library-chat@1.2.0
  - @ngriffin_uk/polychat-library-skills-catalogue@0.4.0
  - @ngriffin_uk/polychat-utility-server@0.3.0
  - @ngriffin_uk/polychat-ai-agents@0.4.0
  - @ngriffin_uk/polychat-ai-prompts@0.4.0
  - @ngriffin_uk/polychat-ai-experiments@0.2.2
  - @ngriffin_uk/polychat-ai-model-providers@0.3.1
  - @ngriffin_uk/polychat-ai-sandbox@0.2.3
  - @ngriffin_uk/polychat-ai-skills@0.2.2
  - @ngriffin_uk/polychat-ai-telemetry@0.2.2
  - @ngriffin_uk/polychat-library-benchmarks@0.2.1
  - @ngriffin_uk/polychat-library-flags@0.2.2
  - @ngriffin_uk/polychat-library-interactions@0.1.3
  - @ngriffin_uk/polychat-library-model-registry@0.3.1
  - @ngriffin_uk/polychat-library-sandbox@0.3.2
  - @ngriffin_uk/polychat-library-sites@0.3.1
  - @ngriffin_uk/polychat-ai-workflows@0.2.1
  - @ngriffin_uk/polychat-library-tasks@0.2.1

## 1.3.0

### Minor Changes

- 82c133e: Eval suites can run as a provider batch on OpenAI and Anthropic routes, at about half the price, with results within 24 hours. A new `batch` provider category wraps the OpenAI Batch API and Anthropic Message Batches.
- 005b9f3: Add Bedrock Managed Agents as a remote agent harness. Project chats run on the AgentCore Runtime and execution role from the workspace AWS connection, personal chats on the Runtime and role in user settings with the personal Bedrock key. It shares the OpenAI Agents session stream.
- 393652d: Image generation takes a `seed`, picks one when none is given, and reports it with the result, so the model can reuse it when the person asks to tweak an image and keep the composition.
- e7177c1: The research tool now takes a brief, a depth (quick, standard or deep), a format and a provider instead of fifteen transport options, defaults to Parallel's pro processor rather than ultra, and ships with a web-research skill that sharpens vague briefs with up to three questions before a paid run.
- 7e757d4: Attached documents that would take more than three quarters of the model's context window are replaced with a digest instead of failing the message. Each 50,000-character part is summarised in parallel with the auxiliary model, an overview is built from those summaries, failed parts are named rather than dropped, and complete digests are cached per user by content hash.
- e820856: MCP tool results keep their PNG, JPEG and WebP images for models that read images, and tool-result images reach every provider as real image input instead of serialised base64 text. MCP server settings offer Inspo as a one-click server for design references.
- 7bec25b: Add Polychat Benchmarks: GeoGuess, Countdown, Fermi Bets, Long Odds, Hamster Wheel and Strudel Groove, run on one engine for official, personal and workspace scopes. Results at `/benchmarks` show intervals, Artificial Analysis indexes with attribution, measured cost and a medal table, people can play the auto-scored benchmarks and vote on blind pairs, the Benchmarks app runs them against your own models and keys, and the model selector previews each model's standings.
- 65fbf81: Add the newest live models. Gemini 3.5 Transcribe Live runs transcription sessions (so Notes dictation can use Gemini) and Gemini 3.5 Live Translate runs translation sessions, both through the existing Live API token flow. GPT-Live 1 joins the OpenAI realtime models as a server-brokered WebRTC call with Responses delegation, so the browser never holds a project key.
- 65fbf81: Refresh the realtime providers and Note Taker. Notes dictation now runs on the shared live session with any ready transcription provider and commits OpenAI turns on silence. Gemini Live defaults to Gemini 3.8 Live, OpenAI transcription sends the `languages` field and drops the retired Whisper and GPT-4o models, translation sessions use the dedicated translations endpoints, and proxied transcription sessions settle billing on their measured audio instead of a flat reservation. The proxy audio cap now covers the full session length, Notes lists return excerpts with server-side search, metadata is only described once a note has enough text, and the unused video analysis options are gone.
- b97c227: Recording summaries now come from the auxiliary model as structured notes: a summary, the decisions and the action items with owner and due date when the recording states them. In a project, each action item can be added to the task board.
- c965c69: Sites can borrow colours and fonts from a public reference page. The computer sandbox reads the page's computed background, text, accent colours and font families, and the theme gains an optional custom palette and Google Fonts families that render over the named presets.

### Patch Changes

- 06e4619: Add two deterministic graders for summaries: `fact_coverage` scores the share of required facts (one per line in the case's expected value) an answer keeps, and `grounded_numbers` scores the share of the answer's numbers that appear in the case input.
- e41549c: Keep transcription timings. Providers return segments and words, `/audio/transcribe?timestamps=true` includes them, notes from media quote real `[m:ss]` markers instead of guessing, and recordings play captions and download them as SRT or VTT.
- Updated dependencies [82c133e]
- Updated dependencies [005b9f3]
- Updated dependencies [393652d]
- Updated dependencies [e7177c1]
- Updated dependencies [7e757d4]
- Updated dependencies [e820856]
- Updated dependencies [7bec25b]
- Updated dependencies [65fbf81]
- Updated dependencies [65fbf81]
- Updated dependencies [b97c227]
- Updated dependencies [c965c69]
- Updated dependencies [06e4619]
- Updated dependencies [e41549c]
  - @ngriffin_uk/polychat-utility-core@0.4.0
  - @ngriffin_uk/polychat-ai-providers@0.3.0
  - @ngriffin_uk/polychat-schemas@1.4.0
  - @ngriffin_uk/polychat-ai-model-providers@0.3.0
  - @ngriffin_uk/polychat-library-skills-catalogue@0.3.0
  - @ngriffin_uk/polychat-ai-agents@0.3.0
  - @ngriffin_uk/polychat-ai-integrations@0.3.0
  - @ngriffin_uk/polychat-library-policy@0.3.0
  - @ngriffin_uk/polychat-library-benchmarks@0.2.0
  - @ngriffin_uk/polychat-ai-prompts@0.3.0
  - @ngriffin_uk/polychat-library-sites@0.3.0
  - @ngriffin_uk/polychat-library-model-registry@0.3.0
  - @ngriffin_uk/polychat-ai-billing@0.2.1
  - @ngriffin_uk/polychat-ai-experiments@0.2.1
  - @ngriffin_uk/polychat-ai-functions@0.2.1
  - @ngriffin_uk/polychat-ai-sandbox@0.2.2
  - @ngriffin_uk/polychat-ai-skills@0.2.1
  - @ngriffin_uk/polychat-ai-telemetry@0.2.1
  - @ngriffin_uk/polychat-library-chat@1.1.1
  - @ngriffin_uk/polychat-library-flags@0.2.1
  - @ngriffin_uk/polychat-library-interactions@0.1.2
  - @ngriffin_uk/polychat-library-sandbox@0.3.1
  - @ngriffin_uk/polychat-library-tools@0.3.1
  - @ngriffin_uk/polychat-utility-server@0.2.1
  - @ngriffin_uk/polychat-ai-models@0.2.1

## 1.2.0

### Minor Changes

- 6967a07: Host agent harnesses on Polychat's own ports. The agent worker now runs the Pi and OpenCode harnesses and a Hermes container behind one RPC contract, with models served by the API's OpenAI-compatible `/agents/model` port, workspace tools gated by the permission mode, and every reply streamed into chat as it is generated. OpenAI Agents joins as a remote harness through the same `agent-harness` chat provider. The sandbox worker moves to Sandbox SDK 1.0 with app-owned `Workspace` and `Computer` classes, absorbs the computer worker, and keeps caches and browser profiles with `DirectoryBackup`.

### Patch Changes

- Updated dependencies [6967a07]
  - @ngriffin_uk/polychat-schemas@1.3.0
  - @ngriffin_uk/polychat-library-sandbox@0.3.0
  - @ngriffin_uk/polychat-utility-core@0.3.1
  - @ngriffin_uk/polychat-ai-providers@0.2.1
  - @ngriffin_uk/polychat-ai-sandbox@0.2.1

## 1.1.0

### Minor Changes

- 6db7a00: Add the experimentation primitives. `library-flags` is an OpenFeature-shaped evaluation contract with a rules provider (deterministic bucketing from the targeting key, weighted splits, targeting, enable gates), a Cloudflare Flagship binding adapter and a layered provider that lets the dashboard override code. `ai-experiments` defines flags and experiments in code, assigns users with `feature_flag.evaluation` exposure events, runs work under an assignment, tracks outcomes with assignments attached, and runs offline variant sweeps with metrics. The API wires a per-request `Experiments` into the service context, tags AI generation telemetry with `experiment.<key>` properties, gates the flagged cron tasks through flags whose defaults come from the existing environment toggles, accepts an optional `FLAGS` Flagship binding, and serves `GET /flags/bootstrap`. Cron `enabledWhen` may now be asynchronous.
- 4968623: Add the sandbox primitives. `library-sandbox` collects the mechanisms the API, sandbox Worker and computer Worker each carried: the dynamic Worker evaluation template and content-addressed code ids, outbound policy with a virtual tools origin, lease fences, HMAC-signed grants, execution control with pause and cancel, output redaction and request helpers. `ai-sandbox` composes them over Cloudflare's Worker Loader into `createEvaluator`, the loopback `OutboundGateway` entrypoint and `createCodeMode`. The API gains the `run_code` tool (backed by the `LOADER` binding) that runs model-written JavaScript in a fresh isolate and routes `tools.<name>(args)` calls back through the function registry. The computer Worker now fences leases and signs screen grants through the library and reports stale leases by code; the sandbox Worker uses the shared execution control, cancellation and redaction, and verifies JWTs with `@ngriffin_uk/auth-jwt` instead of a hand-rolled HS256 check.
- dd4389b: Let the model edit a large artifact without rewriting it. An artifact tagged `mode="edit"` carries FIND/REPLACE blocks, and the API applies them to the latest version of that artifact when the turn finishes, storing and sending the full updated artifact. Each FIND must match exactly once. While a reply streams the thread shows that the artifact is updating, and an edit that cannot be applied is reported rather than rendered.
- 3c23660: When a teammate started from a Slack, Telegram or email thread hands work to a delegate, the follow-up it writes once that work reports back is now sent to the same thread. The sender mapping and binding are rechecked before sending, and each follow-up is delivered at most once.
- 462cbe7: Let the model search earlier conversations. `search_conversations` returns one excerpt per matching conversation with its title and date, scoped to the user's personal chats or, inside a project, to that project after an access check. It is on by default for signed-in chats. The unused, unescaped `MessageRepository.searchMessages` is replaced by the scoped query, and `excerptAround` joins the shared string helpers.
- d25fd94: Let people reach Polychat by email. A personal email binding is keyed by the address you write from, linked with the usual one-time command, and answered by threaded plain-text replies. Inbound mail arrives through the Worker email handler and is only accepted when a DKIM signature aligned with its From domain also covers the To or Cc header naming Polychat's inbox, so forged senders and replayed messages are refused. Auto-replies are ignored to avoid loops.
- 5ead2cc: Import GitHub and Linear issues into Work and review exact GitHub PR revisions manually or through signed automatic intake. Retain captured Sources and review Outputs, isolate each workspace and credential owner, and approve publication separately.

  Apply migration `0061_project_task_integrations` before deployment. Configure the GitHub webhook secret and pull-request events for automatic intake, and pull-request write permission for publication.

- dd4389b: Let React artifacts show live data and charts. An artifact can declare read-only connector reads in a leading `<bindings>` block and read them with `usePolychatData` from `@polychat/data`. The host runs each read through the API, which takes the declaration from the stored message, refuses operations that change anything, only lets a refetch change declared arguments, caches results for a minute and rate-limits each artifact. React artifacts now compile with Sucrase instead of Babel standalone, can import `recharts`, and are assembled without string replacement, so `$` sequences and `</script>` in component source no longer corrupt the page.
- c126d04: Add model governance to Work. Workspaces can search Hugging Face, import models and datasets pinned to a commit, and review static inspection evidence that never loads the weights. Approvals follow versioned policies with dry runs, exceptions and expiry. Suites can be compared across serving routes with confidence intervals, and fine-tunes run on Hugging Face Jobs from governed conversation snapshots with lineage and a compute record. Approved versions can be served on dedicated Inference Endpoints, drift is caught by nightly replays, and any route or version exports as a CycloneDX ML-BOM. Workspaces can enforce approved routes in project chats, and generations carry route and version tags. Each workspace connects its own Hugging Face account or organisation under Govern, with the platform token as an optional default, and retiring a deployed route deletes its endpoint. Training moves from Profile to Models › Build, and Hub staging for Bedrock imports is keyed by commit.
- 90f7110: Turn Work › Models into a model platform on the workspace's own provider accounts. Connect Hugging Face, AWS, Together, Fireworks, Nebius, Google Vertex, Azure AI Foundry, RunPod, Cloudflare Workers AI or any OpenAI-compatible endpoint, then upload weights or register them from a bucket, build governed datasets from files, the Hub, buckets, rated conversations or a teacher model, and train with supervised, preference, reinforcement, distillation, embedding, merge or quantise runs after comparing trainers on fit and cost. Deployments are sized and priced per host, serve through aliases with eval gates, canaries and rollback, and appear in chat as models. Governance adds per-action permissions with separation of duties, budgets with spend approval, idle pause, revocation across lineage, erasure requests, an audit trail and CycloneDX, SPDX, model card and training content exports.

  The personal Training app, the training Worker and `component-experiences/training` are removed, and the API now mounts the platform under `/model-platform`.

- 251ac59: Use remote MCP servers with any model. When MCP is enabled and the model has no hosted MCP tool, or a server's credential belongs to Polychat, the turn gets `mcp_list_tools` and `mcp_call_tool`, which call the server directly through a new Streamable HTTP client. Calls are classed as writes, so they follow the same approvals as other external writes, and only the tools a connection allows can run. MCP connections can now sign in with OAuth (discovery, dynamic client registration, PKCE and refresh) with tokens stored encrypted, and token connections can be kept for Polychat instead of OpenAI.
- 41bb6a8: Short skills can now apply themselves to the messages they help with. A skill marked `activation: per-message` (or saved with "apply automatically") is considered before each turn and, when it clearly fits, its instructions are added to that turn only, without a `load_skill` call. Selection has a 1.5 second deadline and never blocks the reply.
- 67b52ed: Give Poly an agenda. `GET /poly/agenda` derives what needs the person, what Poly is working on and what it finished this week from the Poly thread's delegations, goal and latest run, with no new storage. Poly's prompt carries the agenda each turn, the overlay shows it above the thread, and the sidebar's Ask Poly button shows Poly's status. The agenda refreshes on the live delegation, goal and run events for the Poly thread.
- 67b52ed: Let people reach Poly from their own chats. A personal Telegram or Slack binding pointed at Poly continues the Poly thread itself, with Poly's own tools and without navigation, and when a routine result interrupts, Poly also sends it to those bound chats through the idempotent outbound delivery record. Slack proactive messages post at the top of the conversation rather than into a thread.
- 67b52ed: Budget Poly's interruptions. Routines Poly sets up from its thread now report back to it, and each routine result passes through a judged, budgeted handoff before it reaches the person: results waiting on them always interrupt, failures and results a decision policy rates as urgent interrupt within five a day and thirty minutes apart, and everything else is noted quietly. Each occurrence is decided once and recorded as a `poly.handoffs` activity on the Poly thread, and the agenda, Poly's prompt and the overlay list what was noted and why.
- ee31a6d: Make Poly a platform teammate with one continuous thread per person. `POLY_TEAMMATE` is synced like the other platform teammates but kept out of rosters, `GET /poly/home` opens the person's Poly context and its `poly` home conversation, and the overlay always opens that thread through the Poly teammate. Poly runs only in its owner's thread, a Poly thread only runs as Poly, and navigation tools are offered only on turns the person started.
- 67b52ed: Let people approve a Poly write once and for all, for one destination. When Poly at the assistant level waits on a write with a known destination, the approval card offers "Always allow here". The server derives the tool and destination from the stored pending call and keeps the approval on the Poly context for thirty days, where a Cedar condition lets matching writes run unattended. Sends, spending, deletes, credentials and exports still ask every time. Approvals are listed in Poly's autonomy menu and can be revoked there.
- ee31a6d: Let Poly do things in its thread. Poly's grants now cover delegation, goals, memory, research, documents, notes, skills and automations alongside navigation, its thread uses the standard chat prompt with its persona and memory, and `buildStandardChatPrompt` takes a `poly` option that adds Poly's behaviour and the person's current place. `buildPolyPrompt` is removed.
- 6966643: Grant selected actions from existing connectors directly to projects through Plugins, without creating a recipe. Reuse personal accounts, the connector catalogue, project capabilities and existing execution approvals. Preserve exclusions and narrower recipe permissions.
- 462cbe7: Queue follow-ups while a Chat reply is running. The composer stays open during a reply and queues what you type, up to ten messages per conversation, listed above the composer and removable. Queued messages are held as suspended `queued_chat_message` tasks and the next one is released when the run ends, so they send in order even after the tab closes. Work keeps steering the run instead.
- e4ba666: Start a recipe from any service with a private webhook URL. Each webhook can carry an "only run when" condition, can be paused, rotated or deleted, and honours an Idempotency-Key header so retries do not run twice. Payloads reach the recipe as untrusted data and never carry authority. Composio and webhook events now share one admission path.
- 6e76041: Resume delegations whose run was interrupted instead of failing them. Tool calls left without a result are settled first: reads may run again, anything else is reported as of unknown outcome so it is never repeated automatically. A delegation resumes at most twice, before its deadline, within the steps and credit it has left.
- 77a5ee5: Shared conversation links now stop at the moment you shared them. Messages sent afterwards stay private until you choose Update link, and stopping sharing retires the link so sharing again issues a new one. Public reads are sent with no-store, no-referrer and noindex headers.
- 57f8a16: Add Sites, a generative site builder that works from one brief. Jev classifies the brief into a plan (kind, scope, tone, palette, model tier), a tier-selected coding model streams the site as JSON Patch lines against a guardrailed component catalogue, and the shell renders every patch the moment it lands. `library-sites` holds the catalogue, patch stream compiler, validator and repair, prompt assembly, theme tokens and a deterministic Next.js and Tailwind code generator; `component-sites` holds the live React registry, themed preview and code view. Sites persist as revisioned outputs, refine in follow-ups, export as runnable project files, and hand off to a project's sandbox for a full build. The SSE buffer parser now lives once in `utility-core`. Sites are interactive (state, bindings, visibility, repeat, filters and actions in both the live renderer and the generated code), editable in place through an element inspector with zero-token edits and scoped refinement, exportable straight to a pull request with generated images, embeddable in chat through the `build_site` tool, revisioned with restore and public preview links, and judged by Jev at planning, refinement, quality-scoring and prompt-evaluation time.
- 07290f2: Add a teammate autonomy dial. A teammate context can be an observer, an assistant or a partner, enforced by Cedar over each call's effect class: observers only read and draft, assistants ask before writes, partners write within their grants, and sends, spending, deletes, credentials and exports always ask. Poly starts as an assistant and its overlay can change the level. Run triggers now reach tool availability and execution, so Poly's navigation gate holds there too.
- c026725: Add the Waiting on You recipe. It checks connected GitHub, Linear, Slack and Gmail accounts for reviews, assigned work, mentions, threads and emails that are waiting for your reply, ranks them by who is blocked, and suggests one next step for each without changing anything. Run on a schedule by the Poly, urgent items reach you through its usual handoff budget.

### Patch Changes

- ece96c4: Add the billing and telemetry primitives. `ai-billing` holds turn estimates, credit state, rate-card pricing, provider billable units, subscription entitlement, price drift detection, and the usage engine (ledger, credit admission, reservations, plan allowances, infrastructure and capability metering) behind a `UsageStore` contract the API implements over its repositories. `ai-telemetry` holds the logger, a `Telemetry` facade over Analytics Engine, PostHog, beacon and OTLP sinks, AI generation and training-example capture, and token usage helpers. The API takes its logger, metrics recorder and training-example capture from this package, and its `lib/` tree now holds only host infrastructure with every capability under `services/`.
- ece96c4: Move the model catalogue and model policy out of the API. `library-model-catalogue` owns the models.dev data, its schema and the sync script, and `ai-models` owns lookups, tier and lineup resolution, credential authority, reasoning and verbosity rules. The API loads models from these packages and the `sync-models-dev` workflow runs from the catalogue package.
- ece96c4: Add the AI function, agent, tool, workflow and task primitives. `ai-functions` exposes task-shaped calls (`generateText`, `generateObject`, `classify`, `extract`, media and retrieval) over a provider runtime. `ai-agents` builds `Agent` on the decision loop and tool catalogues, and replaces `agent-core` in every host. `library-tools` replaces `library-tool-runtime` and the tool registry schema with definitions, catalogues, validation and execution. `library-tasks` adds outcome settlement, execution leases, handler registries, polling and cron schedules and status machines, and `ai-workflows` wraps them in `on`/`poll`/`every` so the API declares queued tasks, self-rescheduling pollers (now with an attempt cap) and cron jobs in one registry.
- 33133cc: Centralise every authored prompt in a catalogue and a retrieval package. `library-prompts-catalogue` holds all prompt text and fragments as data with a validating schema, variables and conditionals; `ai-prompts` retrieves entries by id, task or variant, renders `{{variable}}` templates, and composes the chat, meta-assistant, sandbox, memory, document, agent, sandbox-worker, provider and panel prompts. Hardcoded prompts are removed from `ai-providers` (image styles and guardrail policies), `ai-functions` (task system prompts), `ai-agents`, `schemas` (council member prompts, teammate and platform teammate briefs) and the API and sandbox worker services, which now source their text from the catalogue.
- ece96c4: Add the provider primitives package and move every provider implementation into it. `ProviderLibrary` owns categorised bootstrapping, alias and lifecycle resolution, per-category decorators, and host error mapping, and providers receive a `ProviderRuntime` (`ProviderHost` plus a resolver for sibling providers) instead of importing host modules. Platform credential detection, user-versus-platform API key resolution, and provider fallback move there from the API. `utility-server` holds the server helpers those providers share, and the API and sandbox Workers resolve providers through the library.
- 33133cc: Move the built-in Agent Skills into a catalogue package. `library-skills-catalogue` owns the SKILL.md documents and resources, the frontmatter schema, document parsing and the `SkillCatalog` resolver; `ai-skills` adds retrieval, resource reads and the `<skill_content>` / `<skill_resource>` formatting. The API keeps authored-skill persistence, availability and scope, and reads built-in skills and formatting from the packages.
- b4c0c65: Add user feedback capture to telemetry. `captureAiFeedback` fans thumbs feedback out to a new AI Gateway sink that patches the stored log (when the message has a log id) and to PostHog as a survey response linked to the chat run trace that produced the message. Provider generation events now use the chat run as `$ai_trace_id` (falling back to the conversation) so feedback and generations link in AI Observability. The chat feedback endpoint accepts a `message_id`, resolves the message, run id, log id and trace id on the backend, and attributes feedback to the latest assistant message when clients send only the conversation. The frontend sends the message id and always shows feedback prompts on assistant messages.
- 462cbe7: Settle dead chat runs without waiting for someone to open them. A scheduled sweep reconciles running or cancelling runs whose thread lease has lapsed, and streamed text is checkpointed on the run so an interrupted turn keeps its partial reply as a stopped message instead of losing it.
- 8c4ed1e: Move Composio and the connector provider abstraction out of the API. `library-composio` owns the configured toolkit catalogue, its schema, the session handle contract and the `composio:sync` script, and `ai-integrations` owns the connector provider registry, operation and approval policy, write-outcome classification, API-key executors, the Composio REST and trigger clients, and the Pashi contract, catalogue and client. The API keeps connection authority, approvals, the private file bridge, run lifecycle, persistence and the function tool surfaces, and consumes both packages through `ai-integrations`.
- b105d00: Paginate flagged dataset rows correctly and preserve remaining warnings when excluding rows. Recalculate revision statistics, reject invalid indexes, reuse repeated exclusions, and recover partial saves without duplicating files.

  Preserve selections after failed actions, open the resulting revision after success, and show dataset loading errors. Fail missing upload previews promptly and cancel source streams when previews stop early.

  Associate switch labels and descriptions automatically when no explicit control ID is supplied.

- 462cbe7: Stop saving blank assistant replies. When a model finishes a step with no visible text and no tool calls, the agent loop retries the request once, then asks for a tool-free answer from what the conversation already holds, and finally writes a plain notice if both come back empty. Every attempt's usage is billed with the turn, and empty replies are logged as `empty_model_response`.
- 0c9087c: Count unread task notifications across the whole inbox. `unread` used to be counted from the returned page only, which is at most 50 rows by default, so it stopped at the page size. `TaskNotificationRepository.countUnreadInbox` now counts over the same filter `listInbox` uses, so "N unread" labels and the Attention badges show the real total.
- b105d00: Require budget checks and approval for deployment resumes and scale increases. Wait for provider provisioning and deletion to finish before marking dedicated deployments deleted, and expose unsupported pause controls in host capabilities.

  Claim the paid continuation after a Together upload so concurrent polls cannot create duplicate endpoints. Preserve uncertain continuation outcomes for reconciliation.

  Preserve input withdrawals on completed training outputs and check current route approval for Chat and custom evaluation judges. Pass validation data to embedding training and run GGUF conversion with checked argument lists.

- b105d00: Verify every published upload file before inspection, including files without Hub hashes, and mark failed publications accurately. Respect pause and delete requests before provisioning, schedule resumed deployments, and calculate idle time from usage and resume events instead of background polling. Validate dataset byte ranges and restrict credentials during redirected downloads.

  Keep route revocations in force until explicit re-approval, record withdrawals for automatically allowed models, and retire affected routes during erasure without revoking the clean dataset revision.

- b105d00: Expose approved workspace aliases in Chat, resolve each alias once per request, and enforce workspace membership, current approval and deployment availability. Apply promotion checks to initial targets and rollbacks, and create deployment aliases without a target until explicitly promoted.

  Claim spend approvals before execution to prevent duplicate starts. Add executing and failed request states, enforce separate approval when configured, and recheck budgets before starting approved work.

  Preserve multipart upload progress under concurrent requests and order alias approval events reliably when timestamps tie. Keep internal evaluation and synthetic dataset calls scoped to their workspace deployment.

- b105d00: Claim provider creation atomically to prevent duplicate training jobs and deployments. Preserve cancellation requests during submission, expose the cancelling state, and register jobs that finish immediately. Recheck model approval before creation and require reconciliation for interrupted provider requests.

  Settle hosting intervals and replace training costs atomically, and preserve accrued costs when pausing, scaling or deleting a deployment. Apply migration 0055 before deploying the API.

- ee31a6d: Call the Poly by its name everywhere. The `meta` conversation type is now `poly`, the `meta_assistant` request field is now `poly`, and the meta assistant contracts, prompts, tools, hooks and overlay are renamed to match (`POLY_NAVIGATION_TOOL_NAMES`, `polyRequestSchema`, `buildPolyPrompt`, `PolyOverlay`, `usePolyNavigation`). A data migration moves stored `meta` conversations to `poly`. Behaviour is unchanged.
- 169e2f5: Add the Polychat CLI, which pairs a terminal, server or gateway through a device code instead of a pasted API key, and show it on the downloads page. The device approval page now shows the code as cells, the requesting client, its expiry and what approval grants. Device sign-in clients no longer trip bot detection when they start and poll.
- 1e5cafb: Let `ask_user` ask for a file. A question can set `requestsFile`, the question card offers an "Attach a file" button for it, and the chosen files are uploaded with the same model rules as composer attachments and sent with the answers.
- cb9ddcc: Declare what each tool changes. `TOOL_EFFECT_CLASSES` names eight effect classes, `ToolDefinition.effects` declares a tool's class and destination, and `resolveToolEffectClass` treats an undeclared tool as a write. The API's built-in catalogue now refuses a tool without effects, and `call_api` and `use_recipe_connector` classify each call from its input.
- Updated dependencies [ece96c4]
- Updated dependencies [6db7a00]
- Updated dependencies [ece96c4]
- Updated dependencies [ece96c4]
- Updated dependencies [33133cc]
- Updated dependencies [ece96c4]
- Updated dependencies [4968623]
- Updated dependencies [33133cc]
- Updated dependencies [b4c0c65]
- Updated dependencies [dd4389b]
- Updated dependencies [d3f1df3]
- Updated dependencies [297b848]
- Updated dependencies [3c23660]
- Updated dependencies [8c4ed1e]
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
  - @ngriffin_uk/polychat-ai-billing@0.2.0
  - @ngriffin_uk/polychat-ai-telemetry@0.2.0
  - @ngriffin_uk/polychat-ai-experiments@0.2.0
  - @ngriffin_uk/polychat-library-flags@0.2.0
  - @ngriffin_uk/polychat-ai-providers@0.2.0
  - @ngriffin_uk/polychat-ai-workflows@0.2.0
  - @ngriffin_uk/polychat-schemas@1.2.0
  - @ngriffin_uk/polychat-ai-models@0.2.0
  - @ngriffin_uk/polychat-ai-functions@0.2.0
  - @ngriffin_uk/polychat-ai-agents@0.2.0
  - @ngriffin_uk/polychat-library-tools@0.3.0
  - @ngriffin_uk/polychat-library-tasks@0.2.0
  - @ngriffin_uk/polychat-ai-prompts@0.2.0
  - @ngriffin_uk/polychat-utility-server@0.2.0
  - @ngriffin_uk/polychat-library-registry@0.3.0
  - @ngriffin_uk/polychat-ai-sandbox@0.2.0
  - @ngriffin_uk/polychat-library-sandbox@0.2.0
  - @ngriffin_uk/polychat-utility-core@0.3.0
  - @ngriffin_uk/polychat-library-skills-catalogue@0.2.0
  - @ngriffin_uk/polychat-ai-skills@0.2.0
  - @ngriffin_uk/polychat-library-chat@1.1.0
  - @ngriffin_uk/polychat-ai-integrations@0.2.0
  - @ngriffin_uk/polychat-ai-model-providers@0.2.0
  - @ngriffin_uk/polychat-library-model-registry@0.2.0
  - @ngriffin_uk/polychat-library-policy@0.2.0
  - @ngriffin_uk/polychat-library-sites@0.2.0
  - @ngriffin_uk/polychat-library-goals@0.1.1
  - @ngriffin_uk/polychat-library-interactions@0.1.1

## 1.0.0

### Major Changes

- f440eb7: Collapse the seven sandbox tools into one `run_sandbox_task` with a `taskType` argument, and add a `sandbox-tasks` skill covering how to pick the type and write a task an unattended run can complete. `run_feature_implementation`, `run_code_review`, `run_test_suite`, `run_bug_fix`, `run_refactoring`, `run_documentation` and `run_migration` are removed.
- f440eb7: Retrieval becomes a tool the model calls. `search_documents` searches the user's own material and returns passages; the `use_rag` request flag, the composer toggle and the RAG settings panel are removed, along with the prompt augmentation that fired on every message whether or not the turn needed it.

  Memory recall splits cleanly: the synthesis stays in the prompt because it is short and always relevant, and per-turn similarity search gives way to `search_memories`, which the model calls when it needs a specific memory.

  Conversation titles are generated as post-turn server work and arrive on the stream, so a first turn no longer costs an extra client round trip. The client still titles conversations the server does not store.

### Minor Changes

- f440eb7: Saved agents now run on the platform prompt. An agent's instructions and few-shot examples become a persona layered into the generated system prompt, so an agent conversation gets safety standards, the skills roster, memory, formatting, channel context and model metadata instead of the agent's own text alone.

  The coding prompt collapses into the standard assembler, which fixes a coding model in agent mode receiving no agent guidelines and a coding model on SMS receiving no channel context.

- 42c36ea: Release the applications from changesets. Merging a changeset that names an application versions it, tags it and publishes a GitHub release with its changelog entry; the desktop release also carries macOS, Windows and Linux archives built on their own runners. The API serves those archives from `/desktop/downloads` and answers the desktop updater from `/desktop/releases`, so neither the website nor the application needs to know where the builds are hosted.
- f440eb7: Run every chat turn through one engine. Streaming and buffered requests now differ only in the transport they hand to the agent loop, so the step budget, tool execution, persistence, usage limits and the goal contract are resolved in one place instead of three.

  Streaming agent turns are now gated by the active goal, which the streaming path previously skipped. Ordinary chat gets the chat mode step budget rather than a single tool round. Memory is classified once per run rather than once per turn, and no longer suppresses goal continuation.

- f440eb7: Second opinions run as a panel. A `second-opinion` skill holds the method and a `second_opinion` tool runs it over `runPanel`, with each reviewer answering on its own model and reading what earlier reviewers said.

  The client no longer builds the review prompt, detects the intent with a regex, or carries the request through message data. The message action sends a plain request and the model chooses the reviewers. `buildOpinionRequestPrompt`, `canRequestOpinionForMessage`, `getOpinionSourceContext`, `OpinionModelPicker` and the `renderOpinionSelector` prop are removed; `CouncilTurnView` becomes `PanelTurnView`, which both panels render through.

### Patch Changes

- f440eb7: `lib/prompts` is the chat system prompt and nothing else. The article, web-search, extract-content and drawing prompts move to the services whose routes they back.

  The prompt no longer compacts itself on small-context models. ADR 0032 found that compact variants drop exactly the detail that prevents a broken result, and the same mechanism was still trimming the principles and metadata sections.

- Updated dependencies [40048e2]
- Updated dependencies [588f262]
- Updated dependencies [ac5b12e]
- Updated dependencies [42c36ea]
- Updated dependencies [e2ffadb]
- Updated dependencies [34728e1]
- Updated dependencies [d841b16]
- Updated dependencies [d841b16]
- Updated dependencies [293b1ca]
- Updated dependencies [f440eb7]
- Updated dependencies [6334297]
- Updated dependencies [fc4ed91]
- Updated dependencies [0a2d695]
- Updated dependencies [2c14529]
- Updated dependencies [1836aad]
- Updated dependencies [19573b8]
  - @ngriffin_uk/polychat-schemas@1.0.0
  - @ngriffin_uk/polychat-utility-core@0.2.0
  - @ngriffin_uk/polychat-library-agent-core@0.2.0
  - @ngriffin_uk/polychat-library-tool-runtime@0.2.0
  - @ngriffin_uk/polychat-library-registry@0.2.0
