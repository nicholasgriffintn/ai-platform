# @ngriffin_uk/polychat-component-models

## 1.4.0

### Minor Changes

- 8363b54: Added Cloudflare AI Gateway as a model provider. Set CLOUDFLARE_API_TOKEN to a gateway token from your Cloudflare dashboard, together with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_GATEWAY_ID, and the gateway's models appear in the catalogue with their provider-prefixed IDs.

  Requests go through the gateway's OpenAI-compatible universal endpoint, authenticated with the cf-aig-authorization header. Upstream provider credentials are resolved by the gateway itself from its stored credentials or Unified Billing, so no per-provider API keys are needed on this side. Gateway features such as caching, rate limiting and logging apply to every request.

- ac7e99c: Added 23 new model providers. SambaNova, SiliconFlow, Novita AI, DigitalOcean, Crusoe, Scaleway, Modal, Venice AI, Phala, OCI Generative AI, Vultr, Tinfoil, NEAR AI, Poe, Eden AI, Helicone, IO.NET and Boundless are available as OpenAI-compatible providers — set their API key and their models appear in the catalogue. Databricks and Snowflake Cortex connect through your workspace host or account identifier alongside the API token. GitLab Duo, IBM watsonx.ai and SAP AI Core are supported with their own sign-in flows: a GitLab token, an IBM Cloud API key with project ID, or an SAP AI Core service key with deployment ID.

  OpenAI-compatible provider endpoints can now include environment placeholders in their base URL, so providers whose address depends on your workspace (Databricks, Snowflake) work without code changes. OCI Generative AI defaults to the Chicago region and accepts a base URL override for other regions.

  The desktop app can also use Atomic Chat as a local model runtime alongside Ollama, LM Studio and llama.cpp — add it in runtime settings and its locally served models appear in the model picker. LM Studio was already supported as a local runtime.

### Patch Changes

- Updated dependencies [8363b54]
- Updated dependencies [ac7e99c]
- Updated dependencies [146f704]
- Updated dependencies [ac7e99c]
- Updated dependencies [ac7e99c]
- Updated dependencies [74e0fdf]
- Updated dependencies [ac7e99c]
  - @ngriffin_uk/polychat-schemas@2.0.0
  - @ngriffin_uk/polychat-component-ui@0.7.6
  - @ngriffin_uk/polychat-utility-react@0.7.6

## 1.3.1

### Patch Changes

- 9d2d8c3: The model picker now adapts to the space it has, so it stays readable in the chat panel on desktop, and each model shows where it runs and its data location on one line. Tips above the composer now clear as soon as you send a message.
- 9d2d8c3: Perplexity's Agent API is now available as a provider. Pick Perplexity Agent in the model picker to chat with Sonar and Perplexity-hosted models, plus Claude, GPT, Gemini and Grok models served through Perplexity, using your Perplexity API key.
- Updated dependencies [ce24694]
- Updated dependencies [765754a]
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
  - @ngriffin_uk/polychat-utility-core@0.12.0
  - @ngriffin_uk/polychat-library-chat@1.5.0
  - @ngriffin_uk/polychat-component-ui@0.7.5
  - @ngriffin_uk/polychat-utility-react@0.7.5

## 1.3.0

### Minor Changes

- 150be98: See where a model handles your data before you choose it. Every model in the picker now shows a data location, and its details link to the provider's own policy for location and retention. Where a provider does not document this, the label says unknown.

### Patch Changes

- Updated dependencies [5edfedc]
- Updated dependencies [e0ffb42]
- Updated dependencies [6d1bb6e]
- Updated dependencies [fd91d91]
- Updated dependencies [8fcabd3]
- Updated dependencies [150be98]
- Updated dependencies [8a4bbaf]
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
  - @ngriffin_uk/polychat-utility-react@0.7.4
  - @ngriffin_uk/polychat-component-ui@0.7.4

## 1.2.8

### Patch Changes

- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
  - @ngriffin_uk/polychat-schemas@1.16.0
  - @ngriffin_uk/polychat-utility-core@0.11.0
  - @ngriffin_uk/polychat-utility-react@0.7.3
  - @ngriffin_uk/polychat-library-chat@1.4.2
  - @ngriffin_uk/polychat-component-ui@0.7.3

## 1.2.7

### Patch Changes

- Updated dependencies [80afaf2]
  - @ngriffin_uk/polychat-schemas@1.14.0
  - @ngriffin_uk/polychat-utility-core@0.10.0
  - @ngriffin_uk/polychat-component-ui@0.7.2
  - @ngriffin_uk/polychat-library-chat@1.4.1
  - @ngriffin_uk/polychat-utility-react@0.7.2

## 1.2.6

### Patch Changes

- Updated dependencies [2a427dd]
- Updated dependencies [54bf2d3]
- Updated dependencies [8642a45]
  - @ngriffin_uk/polychat-component-ui@0.7.0
  - @ngriffin_uk/polychat-schemas@1.12.0
  - @ngriffin_uk/polychat-utility-react@0.7.1

## 1.2.5

### Patch Changes

- 766145d: Live sessions now support push to talk. Turn it on with the hand button next to the microphone, then hold the microphone button or Space to speak and let go to hand the turn over. The microphone stays closed between turns, so background noise no longer interrupts replies. The setting is remembered across Live in chat and with teammates.
- Updated dependencies [0af6a2b]
- Updated dependencies [766145d]
- Updated dependencies [afe0236]
- Updated dependencies [c79e769]
- Updated dependencies [810eff4]
- Updated dependencies [00f22ad]
  - @ngriffin_uk/polychat-schemas@1.10.0
  - @ngriffin_uk/polychat-utility-react@0.7.0
  - @ngriffin_uk/polychat-utility-core@0.9.0
  - @ngriffin_uk/polychat-component-ui@0.6.2
  - @ngriffin_uk/polychat-library-chat@1.3.3

## 1.2.4

### Patch Changes

- Updated dependencies [5d70d5d]
- Updated dependencies [8f480ac]
  - @ngriffin_uk/polychat-schemas@1.9.0
  - @ngriffin_uk/polychat-utility-core@0.8.0
  - @ngriffin_uk/polychat-utility-react@0.6.0
  - @ngriffin_uk/polychat-component-ui@0.6.1
  - @ngriffin_uk/polychat-library-chat@1.3.2

## 1.2.3

### Patch Changes

- Updated dependencies [ce66ee9]
- Updated dependencies [11dabe3]
- Updated dependencies [ed38a63]
- Updated dependencies [48eb3dc]
- Updated dependencies [ed38a63]
  - @ngriffin_uk/polychat-schemas@1.8.0
  - @ngriffin_uk/polychat-utility-react@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.7.0
  - @ngriffin_uk/polychat-component-ui@0.6.0
  - @ngriffin_uk/polychat-library-chat@1.3.1

## 1.2.2

### Patch Changes

- Updated dependencies [187afde]
- Updated dependencies [d2905a6]
- Updated dependencies [0fe409a]
- Updated dependencies [0fe409a]
- Updated dependencies [e0ca7c6]
- Updated dependencies [e0ca7c6]
  - @ngriffin_uk/polychat-schemas@1.6.0
  - @ngriffin_uk/polychat-utility-core@0.6.0
  - @ngriffin_uk/polychat-component-ui@0.5.1
  - @ngriffin_uk/polychat-library-chat@1.2.1
  - @ngriffin_uk/polychat-utility-react@0.4.1

## 1.2.1

### Patch Changes

- 7accf45: Pull typed values out of text and images with Cloudflare's Clairic.

  - **Extraction models.** Clairic joins the catalogue as the first extraction model. Give it some text, or up to four images, and a list of named fields, and it returns each one as the type you asked for: a span of the text, a number, a date, a duration, a list, or an estimate or forecast with an 80% range. Anything the input does not say comes back empty with a best guess, never made up.
  - **`POST /extractions`.** Send `state`, `fields` and optional `images` and `reference_date`. Every scalar answer carries `confidence` and `p_null`, so you can decide in code which values to trust.
  - **Extract values tool.** Chat, Poly and automations can call `extract_values` to read order numbers, totals and dates from an email or invoice in one fast call, then hand the values to `decide`.
  - **Paperwork.** A new app for receipts, invoices and damage claims. Drop in photos or paste text, and each figure comes back with a confidence, the source highlighted where it was found, a running total and a CSV export.

- Updated dependencies [8b2929f]
- Updated dependencies [8b965f6]
- Updated dependencies [91c7d3d]
- Updated dependencies [7accf45]
- Updated dependencies [911642e]
- Updated dependencies [a9f7c20]
- Updated dependencies [bf39c94]
- Updated dependencies [b3e3ea2]
- Updated dependencies [1fe4222]
- Updated dependencies [06c02dd]
- Updated dependencies [f4841cd]
- Updated dependencies [abf8eb7]
- Updated dependencies [7b5038c]
- Updated dependencies [80fee8e]
- Updated dependencies [8b965f6]
- Updated dependencies [0a57f73]
- Updated dependencies [6efa93c]
- Updated dependencies [11381a9]
- Updated dependencies [91c7d3d]
- Updated dependencies [7b36da1]
- Updated dependencies [80fee8e]
- Updated dependencies [7a9f872]
- Updated dependencies [7accf45]
- Updated dependencies [d7716ff]
  - @ngriffin_uk/polychat-schemas@1.5.0
  - @ngriffin_uk/polychat-utility-core@0.5.0
  - @ngriffin_uk/polychat-component-ui@0.5.0
  - @ngriffin_uk/polychat-library-chat@1.2.0
  - @ngriffin_uk/polychat-utility-react@0.4.0

## 1.2.0

### Minor Changes

- 7bec25b: Add Polychat Benchmarks: GeoGuess, Countdown, Fermi Bets, Long Odds, Hamster Wheel and Strudel Groove, run on one engine for official, personal and workspace scopes. Results at `/benchmarks` show intervals, Artificial Analysis indexes with attribution, measured cost and a medal table, people can play the auto-scored benchmarks and vote on blind pairs, the Benchmarks app runs them against your own models and keys, and the model selector previews each model's standings.

### Patch Changes

- 005b9f3: Add Bedrock Managed Agents as a remote agent harness. Project chats run on the AgentCore Runtime and execution role from the workspace AWS connection, personal chats on the Runtime and role in user settings with the personal Bedrock key. It shares the OpenAI Agents session stream.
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
  - @ngriffin_uk/polychat-component-ui@0.4.1
  - @ngriffin_uk/polychat-library-chat@1.1.1
  - @ngriffin_uk/polychat-utility-react@0.3.1

## 1.1.1

### Patch Changes

- 6967a07: Host agent harnesses on Polychat's own ports. The agent worker now runs the Pi and OpenCode harnesses and a Hermes container behind one RPC contract, with models served by the API's OpenAI-compatible `/agents/model` port, workspace tools gated by the permission mode, and every reply streamed into chat as it is generated. OpenAI Agents joins as a remote harness through the same `agent-harness` chat provider. The sandbox worker moves to Sandbox SDK 1.0 with app-owned `Workspace` and `Computer` classes, absorbs the computer worker, and keeps caches and browser profiles with `DirectoryBackup`.
- Updated dependencies [6967a07]
  - @ngriffin_uk/polychat-schemas@1.3.0
  - @ngriffin_uk/polychat-utility-core@0.3.1

## 1.1.0

### Minor Changes

- 462cbe7: Record how long providers keep API prompts and replies. Model configs gain an optional `dataRetention` block with the documented maximum days, how zero retention is reached (`default`, `account_setting` or `on_request`) and the policy URL. OpenAI, Azure OpenAI, Anthropic, Gemini API, Groq, Mistral and Bedrock carry their published defaults, and the model picker's hover preview shows them with a link to the policy.
- c126d04: Add model governance to Work. Workspaces can search Hugging Face, import models and datasets pinned to a commit, and review static inspection evidence that never loads the weights. Approvals follow versioned policies with dry runs, exceptions and expiry. Suites can be compared across serving routes with confidence intervals, and fine-tunes run on Hugging Face Jobs from governed conversation snapshots with lineage and a compute record. Approved versions can be served on dedicated Inference Endpoints, drift is caught by nightly replays, and any route or version exports as a CycloneDX ML-BOM. Workspaces can enforce approved routes in project chats, and generations carry route and version tags. Each workspace connects its own Hugging Face account or organisation under Govern, with the platform token as an optional default, and retiring a deployed route deletes its endpoint. Training moves from Profile to Models › Build, and Hub staging for Bedrock imports is keyed by commit.
- 90f7110: Turn Work › Models into a model platform on the workspace's own provider accounts. Connect Hugging Face, AWS, Together, Fireworks, Nebius, Google Vertex, Azure AI Foundry, RunPod, Cloudflare Workers AI or any OpenAI-compatible endpoint, then upload weights or register them from a bucket, build governed datasets from files, the Hub, buckets, rated conversations or a teacher model, and train with supervised, preference, reinforcement, distillation, embedding, merge or quantise runs after comparing trainers on fit and cost. Deployments are sized and priced per host, serve through aliases with eval gates, canaries and rollback, and appear in chat as models. Governance adds per-action permissions with separation of duties, budgets with spend approval, idle pause, revocation across lineage, erasure requests, an audit trail and CycloneDX, SPDX, model card and training content exports.

  The personal Training app, the training Worker and `component-experiences/training` are removed, and the API now mounts the platform under `/model-platform`.

### Patch Changes

- b105d00: Expose approved workspace aliases in Chat, resolve each alias once per request, and enforce workspace membership, current approval and deployment availability. Apply promotion checks to initial targets and rollbacks, and create deployment aliases without a target until explicitly promoted.

  Claim spend approvals before execution to prevent duplicate starts. Add executing and failed request states, enforce separate approval when configured, and recheck budgets before starting approved work.

  Preserve multipart upload progress under concurrent requests and order alias approval events reliably when timestamps tie. Keep internal evaluation and synthetic dataset calls scoped to their workspace deployment.

- b105d00: Claim provider creation atomically to prevent duplicate training jobs and deployments. Preserve cancellation requests during submission, expose the cancelling state, and register jobs that finish immediately. Recheck model approval before creation and require reconciliation for interrupted provider requests.

  Settle hosting intervals and replace training costs atomically, and preserve accrued costs when pausing, scaling or deleting a deployment. Apply migration 0055 before deploying the API.

- 1df361b: Remove unused public exports and dead helpers, consolidate duplicated duration, identifier, status, model-grouping, JSON, SMS and timing-safe comparison logic into shared modules, narrow the desktop backend option types to the interfaces each runner uses, and surface previously silent validation and rewrite failures in the UI.
- Updated dependencies [6db7a00]
- Updated dependencies [ece96c4]
- Updated dependencies [33133cc]
- Updated dependencies [4968623]
- Updated dependencies [b4c0c65]
- Updated dependencies [dd4389b]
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
- Updated dependencies [5deae3a]
- Updated dependencies [6966643]
- Updated dependencies [1e5cafb]
- Updated dependencies [462cbe7]
- Updated dependencies [e4ba666]
- Updated dependencies [1df361b]
- Updated dependencies [6e76041]
- Updated dependencies [d3f1df3]
- Updated dependencies [57f8a16]
- Updated dependencies [07290f2]
- Updated dependencies [cb9ddcc]
  - @ngriffin_uk/polychat-schemas@1.2.0
  - @ngriffin_uk/polychat-utility-core@0.3.0
  - @ngriffin_uk/polychat-library-chat@1.1.0
  - @ngriffin_uk/polychat-component-ui@0.4.0
  - @ngriffin_uk/polychat-utility-react@0.3.0

## 1.0.1

### Patch Changes

- Updated dependencies [4789c96]
- Updated dependencies [505ce6a]
- Updated dependencies [4789c96]
- Updated dependencies [34380a3]
  - @ngriffin_uk/polychat-schemas@1.1.0
  - @ngriffin_uk/polychat-component-ui@0.3.0

## 1.0.0

### Major Changes

- f440eb7: Second opinions run as a panel. A `second-opinion` skill holds the method and a `second_opinion` tool runs it over `runPanel`, with each reviewer answering on its own model and reading what earlier reviewers said.

  The client no longer builds the review prompt, detects the intent with a regex, or carries the request through message data. The message action sends a plain request and the model chooses the reviewers. `buildOpinionRequestPrompt`, `canRequestOpinionForMessage`, `getOpinionSourceContext`, `OpinionModelPicker` and the `renderOpinionSelector` prop are removed; `CouncilTurnView` becomes `PanelTurnView`, which both panels render through.

### Minor Changes

- 6334297: Move the shipped render implementations into their packages and replace the placeholder interfaces.

  Host seams added so render modules stay portable:

  - `component-ui` exposes `LinkProvider`, `Link`, and `NavLink`; hosts pass resolved hrefs and supply
    their own router.
  - `library-surface` defines `SurfaceAnalytics`, and `library-react` exposes `AnalyticsProvider` and
    `useAnalytics`, so render modules report events without knowing the provider.
  - `component-content` exposes `CustomResponseViewProvider`, so tool responses that need host data
    are registered by the application and unknown names fall back to the raw JSON view.

  Render ownership:

  - `component-ui`: page shell frame and header registry, page primitives, empty and sign-in states,
    loading spinner, page skeletons, and the file uploader presentation.
  - `component-models`: the provider icon registry and `ProviderGlyph`, Artificial Analysis panel,
    model options and lists, auto-router picker, hover preview, and the controlled selector trigger
    and panel.
  - `component-navigation`: sidebar parts, settings popover, theme and more-options menus,
    conversation list and controls, storage notice, and the search dialog.
  - `component-capabilities`: capability and app cards, experience grid, capability theme helpers,
    dynamic tool form, tool configuration dialog, tool result card, and the recipe card and dialogs.
  - `component-content`: generated response views, artefact classification, actions, callout, inline
    preview, document editor, and the sandboxed artefact renderers.
  - `component-conversation`: message content, actions, tool and function messages, citations,
    reasoning, search grounding, connector approval, agent trace, composer input and menus, council
    controls, keyboard shortcuts, and the welcome screen.
  - `component-account`: account sidebar shell, agent, team, connector, and provider views, the user
    settings form, and the provider and connector credential modals.
  - `component-workspaces`: workspace and project cards, member, invitation, governance, knowledge,
    coding environment, and activity views, Work sidebar navigation, and the create/invite dialogs.
  - `component-experiences`: article, note, and podcast presentation under `/content`; canvas and
    drawing under `/media`; the Strudel player under `/music` with the runtime as an optional peer;
    training panels and forms under `/training`.

  Shared behaviour moved below the render layer:

  - `schemas`: chat modes, model selection, region variants, provider display, token formatting,
    auto-router modes, reasoning helpers, recipe presentation, article report contracts, connector
    approval parsing, and model tool configuration parsing.
  - `library-chat`: the conversation message contract plus message, artefact, agent-trace, opinion,
    branching, compaction, speech, composer-command, and tool-result helpers, each on its own subpath.
  - `utility-core` gains `generateId`, `formatBytes`, and `getErrorMessage`; `utility-react` gains
    `useFileUpload` and `containsEventTarget`.

### Patch Changes

- 40048e2: Add GPT-6 Astra model presentation and extend model and chat contracts for OpenAI prompt-cache controls, asynchronous tools, reasoning configuration updates, and long-context billing.
- 34728e1: Establish the reusable React frontend package graph, host controls, shared contracts, runtime
  libraries, render modules, tooling presets, and publishable package interfaces.
- f5560d1: Add icons for the providers and model families that previously fell back to a coloured initial, and document the substring ordering rule for `MODEL_ICONS`.
- Updated dependencies [40048e2]
- Updated dependencies [588f262]
- Updated dependencies [ac5b12e]
- Updated dependencies [42c36ea]
- Updated dependencies [e2ffadb]
- Updated dependencies [34728e1]
- Updated dependencies [d841b16]
- Updated dependencies [bab4559]
- Updated dependencies [6334297]
- Updated dependencies [fc4ed91]
- Updated dependencies [f440eb7]
- Updated dependencies [0a2d695]
- Updated dependencies [1836aad]
- Updated dependencies [19573b8]
  - @ngriffin_uk/polychat-schemas@1.0.0
  - @ngriffin_uk/polychat-library-chat@1.0.0
  - @ngriffin_uk/polychat-component-ui@0.2.0
  - @ngriffin_uk/polychat-utility-core@0.2.0
  - @ngriffin_uk/polychat-utility-react@0.2.0
