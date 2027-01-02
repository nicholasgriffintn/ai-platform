# @ngriffin_uk/polychat-ai-telemetry

## 0.4.6

### Patch Changes

- Updated dependencies [8363b54]
- Updated dependencies [ac7e99c]
- Updated dependencies [146f704]
- Updated dependencies [ac7e99c]
- Updated dependencies [ac7e99c]
- Updated dependencies [74e0fdf]
- Updated dependencies [ac7e99c]
  - @ngriffin_uk/polychat-schemas@2.0.0
  - @ngriffin_uk/polychat-utility-server@0.9.1

## 0.4.5

### Patch Changes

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
  - @ngriffin_uk/polychat-utility-server@0.9.0

## 0.4.4

### Patch Changes

- a0a1f20: Chat prompts and responses from people who allow it now appear in Sentry Conversations. Generation spans carry the conversation ID and Sentry's message format, including tool calls and results. Attachments are replaced with a placeholder, and long conversations keep their newest messages.

## 0.4.3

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
  - @ngriffin_uk/polychat-utility-server@0.8.0

## 0.4.2

### Patch Changes

- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
  - @ngriffin_uk/polychat-schemas@1.16.0
  - @ngriffin_uk/polychat-utility-core@0.11.0
  - @ngriffin_uk/polychat-utility-server@0.7.1

## 0.4.1

### Patch Changes

- Updated dependencies [80afaf2]
  - @ngriffin_uk/polychat-schemas@1.14.0
  - @ngriffin_uk/polychat-utility-core@0.10.0
  - @ngriffin_uk/polychat-utility-server@0.7.0

## 0.4.0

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
  - @ngriffin_uk/polychat-schemas@1.13.0

## 0.3.0

### Minor Changes

- 701256c: AI observability now goes to Sentry instead of PostHog. Pass a `sentry` client to `createWorkerTelemetry` and every model and embedding call is recorded as a `gen_ai` span for Sentry AI agent monitoring, with prompt and response content only for users who allow training data. Response thumbs feedback becomes Sentry user feedback tagged with the chat trace. The PostHog sink, its configuration helpers and the `usePostHogClient` hook are removed, and product analytics events continue through Beacon and Analytics Engine.

### Patch Changes

- Updated dependencies [0af6a2b]
- Updated dependencies [afe0236]
- Updated dependencies [c79e769]
- Updated dependencies [810eff4]
- Updated dependencies [00f22ad]
  - @ngriffin_uk/polychat-schemas@1.10.0
  - @ngriffin_uk/polychat-utility-core@0.9.0
  - @ngriffin_uk/polychat-utility-server@0.6.1

## 0.2.5

### Patch Changes

- Updated dependencies [5d70d5d]
- Updated dependencies [8f480ac]
  - @ngriffin_uk/polychat-schemas@1.9.0
  - @ngriffin_uk/polychat-utility-core@0.8.0
  - @ngriffin_uk/polychat-utility-server@0.6.0

## 0.2.4

### Patch Changes

- Updated dependencies [ce66ee9]
- Updated dependencies [11dabe3]
- Updated dependencies [ed38a63]
- Updated dependencies [48eb3dc]
- Updated dependencies [ed38a63]
  - @ngriffin_uk/polychat-schemas@1.8.0
  - @ngriffin_uk/polychat-utility-server@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.7.0

## 0.2.3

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

## 0.2.2

### Patch Changes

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
  - @ngriffin_uk/polychat-utility-server@0.3.0

## 0.2.1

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
  - @ngriffin_uk/polychat-utility-server@0.2.1

## 0.2.0

### Minor Changes

- ece96c4: Add the billing and telemetry primitives. `ai-billing` holds turn estimates, credit state, rate-card pricing, provider billable units, subscription entitlement, price drift detection, and the usage engine (ledger, credit admission, reservations, plan allowances, infrastructure and capability metering) behind a `UsageStore` contract the API implements over its repositories. `ai-telemetry` holds the logger, a `Telemetry` facade over Analytics Engine, PostHog, beacon and OTLP sinks, AI generation and training-example capture, and token usage helpers. The API takes its logger, metrics recorder and training-example capture from this package, and its `lib/` tree now holds only host infrastructure with every capability under `services/`.
- b4c0c65: Add user feedback capture to telemetry. `captureAiFeedback` fans thumbs feedback out to a new AI Gateway sink that patches the stored log (when the message has a log id) and to PostHog as a survey response linked to the chat run trace that produced the message. Provider generation events now use the chat run as `$ai_trace_id` (falling back to the conversation) so feedback and generations link in AI Observability. The chat feedback endpoint accepts a `message_id`, resolves the message, run id, log id and trace id on the backend, and attributes feedback to the latest assistant message when clients send only the conversation. The frontend sends the message id and always shows feedback prompts on assistant messages.

### Patch Changes

- Updated dependencies [6db7a00]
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
  - @ngriffin_uk/polychat-schemas@1.2.0
  - @ngriffin_uk/polychat-utility-server@0.2.0
  - @ngriffin_uk/polychat-utility-core@0.3.0
