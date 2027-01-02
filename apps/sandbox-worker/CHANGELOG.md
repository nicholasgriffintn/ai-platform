# @assistant/sandbox-worker

## 0.3.1

### Patch Changes

- Updated dependencies [8363b54]
- Updated dependencies [ac7e99c]
- Updated dependencies [146f704]
- Updated dependencies [ac7e99c]
- Updated dependencies [ac7e99c]
- Updated dependencies [74e0fdf]
- Updated dependencies [ac7e99c]
  - @ngriffin_uk/polychat-schemas@2.0.0
  - @ngriffin_uk/polychat-library-client@0.17.0
  - @ngriffin_uk/polychat-library-interactions@0.1.11
  - @ngriffin_uk/polychat-utility-server@0.9.1

## 0.3.0

### Minor Changes

- 05e0052: Cloud coding agents now read, search and edit files with dedicated tools, recover from failed steps, and run your quality checks before they finish. The prompt strategy setting has gone, because the agent now works out its own approach for each task.

### Patch Changes

- Updated dependencies [ea2efe3]
- Updated dependencies [8c14d5e]
- Updated dependencies [05e0052]
  - @ngriffin_uk/polychat-schemas@1.20.0

## 0.2.12

### Patch Changes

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
  - @ngriffin_uk/polychat-library-client@0.16.0
  - @ngriffin_uk/polychat-library-tools@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.12.0
  - @ngriffin_uk/polychat-utility-server@0.9.0
  - @ngriffin_uk/polychat-ai-models@0.6.0
  - @ngriffin_uk/polychat-library-policy@0.6.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.4
  - @ngriffin_uk/polychat-ai-agents@0.4.11
  - @ngriffin_uk/polychat-library-interactions@0.1.10
  - @ngriffin_uk/polychat-library-sandbox@0.3.10

## 0.2.11

### Patch Changes

- 8fcabd3: Polychat now feels quicker across web, desktop and iOS. Replies start sooner, long replies stream more smoothly, and the web and desktop apps download less before they open.

  The inbox and bulk read actions respond faster, hosted computer actions take less time, and opening chats on desktop no longer holds up the window. Desktop can take up to 10 minutes to notice a newly installed agent CLI.

- 777a55e: Cancelling a queued sandbox run now stops it, and a run that loses its worker connection, stops responding or is interrupted now fails and returns its held credits instead of staying in progress. Cancelled and finished tasks stay that way when a run finishes at the same moment, and two conflicting status changes now ask you to refresh. Two admins deciding the same hire can no longer both win, and a manual pause on a teammate is no longer replaced by a budget pause. On iOS, Apple Health sharing now belongs to the account that turned it on and ends at sign-out, so turn it on again after updating or signing back in, and opening the app offline keeps you signed in. Notes save your last edits when you leave mid-save, the microphone turns off when you leave the chat, spoken replies no longer get stuck on generating, and a failed dictation session no longer looks live. Generated images and Google Fonts now show in site previews, and the preview no longer comes up blank where a browser blocks its sandboxed frame from loading files. Sites hold refinements and manual edits until image generation finishes. On desktop, reopening a terminal straight after closing it keeps the new one working, and stopping an agent no longer hangs behind a stuck message. Logging in to several servers at once from the CLI keeps all of them.
- Updated dependencies [5edfedc]
- Updated dependencies [e0ffb42]
- Updated dependencies [6d1bb6e]
- Updated dependencies [777a55e]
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
  - @ngriffin_uk/polychat-library-client@0.15.0
  - @ngriffin_uk/polychat-utility-server@0.8.0
  - @ngriffin_uk/polychat-library-tools@0.4.7
  - @ngriffin_uk/polychat-library-policy@0.5.1
  - @ngriffin_uk/polychat-ai-agents@0.4.10
  - @ngriffin_uk/polychat-ai-models@0.5.2
  - @ngriffin_uk/polychat-library-sandbox@0.3.9

## 0.2.10

### Patch Changes

- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
- Updated dependencies [7be58a1]
- Updated dependencies [18e8453]
  - @ngriffin_uk/polychat-library-client@0.14.0
  - @ngriffin_uk/polychat-schemas@1.16.0
  - @ngriffin_uk/polychat-utility-core@0.11.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.3
  - @ngriffin_uk/polychat-library-tools@0.4.6
  - @ngriffin_uk/polychat-utility-server@0.7.1
  - @ngriffin_uk/polychat-ai-agents@0.4.9
  - @ngriffin_uk/polychat-library-interactions@0.1.9
  - @ngriffin_uk/polychat-library-sandbox@0.3.8

## 0.2.9

### Patch Changes

- Updated dependencies [80afaf2]
  - @ngriffin_uk/polychat-schemas@1.14.0
  - @ngriffin_uk/polychat-library-client@0.13.0
  - @ngriffin_uk/polychat-utility-core@0.10.0
  - @ngriffin_uk/polychat-utility-server@0.7.0
  - @ngriffin_uk/polychat-ai-agents@0.4.8
  - @ngriffin_uk/polychat-ai-prompts@0.6.2
  - @ngriffin_uk/polychat-library-interactions@0.1.8
  - @ngriffin_uk/polychat-library-sandbox@0.3.7
  - @ngriffin_uk/polychat-library-tools@0.4.5
  - @ngriffin_uk/polychat-ai-models@0.5.1

## 0.2.8

### Patch Changes

- Updated dependencies [69adfec]
  - @ngriffin_uk/polychat-library-client@0.12.0
  - @ngriffin_uk/polychat-schemas@1.13.0
  - @ngriffin_uk/polychat-ai-agents@0.4.7

## 0.2.7

### Patch Changes

- Updated dependencies [2a427dd]
- Updated dependencies [54bf2d3]
  - @ngriffin_uk/polychat-library-client@0.11.0
  - @ngriffin_uk/polychat-schemas@1.12.0
  - @ngriffin_uk/polychat-ai-agents@0.4.6
  - @ngriffin_uk/polychat-ai-prompts@0.6.1

## 0.2.6

### Patch Changes

- Updated dependencies [36500dd]
- Updated dependencies [dd3f0e0]
  - @ngriffin_uk/polychat-schemas@1.11.0
  - @ngriffin_uk/polychat-library-client@0.10.0
  - @ngriffin_uk/polychat-ai-agents@0.4.5

## 0.2.5

### Patch Changes

- Updated dependencies [0af6a2b]
- Updated dependencies [766145d]
- Updated dependencies [00f22ad]
- Updated dependencies [afe0236]
- Updated dependencies [701256c]
- Updated dependencies [c79e769]
- Updated dependencies [810eff4]
- Updated dependencies [00f22ad]
  - @ngriffin_uk/polychat-schemas@1.10.0
  - @ngriffin_uk/polychat-library-client@0.9.0
  - @ngriffin_uk/polychat-ai-prompts@0.6.0
  - @ngriffin_uk/polychat-utility-core@0.9.0
  - @ngriffin_uk/polychat-ai-agents@0.4.4
  - @ngriffin_uk/polychat-library-interactions@0.1.7
  - @ngriffin_uk/polychat-library-sandbox@0.3.6
  - @ngriffin_uk/polychat-library-tools@0.4.4
  - @ngriffin_uk/polychat-utility-server@0.6.1

## 0.2.4

### Patch Changes

- Updated dependencies [5d70d5d]
- Updated dependencies [8f480ac]
  - @ngriffin_uk/polychat-schemas@1.9.0
  - @ngriffin_uk/polychat-library-client@0.8.0
  - @ngriffin_uk/polychat-library-policy@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.8.0
  - @ngriffin_uk/polychat-utility-server@0.6.0
  - @ngriffin_uk/polychat-library-sandbox@0.3.5
  - @ngriffin_uk/polychat-library-tools@0.4.3
  - @ngriffin_uk/polychat-ai-prompts@0.5.1
  - @ngriffin_uk/polychat-ai-agents@0.4.3
  - @ngriffin_uk/polychat-library-interactions@0.1.6

## 0.2.3

### Patch Changes

- Updated dependencies [ce66ee9]
- Updated dependencies [11dabe3]
- Updated dependencies [ed38a63]
- Updated dependencies [48eb3dc]
- Updated dependencies [ed38a63]
  - @ngriffin_uk/polychat-schemas@1.8.0
  - @ngriffin_uk/polychat-library-client@0.7.0
  - @ngriffin_uk/polychat-ai-prompts@0.5.0
  - @ngriffin_uk/polychat-utility-server@0.5.0
  - @ngriffin_uk/polychat-utility-core@0.7.0
  - @ngriffin_uk/polychat-ai-agents@0.4.2
  - @ngriffin_uk/polychat-library-sandbox@0.3.4
  - @ngriffin_uk/polychat-library-tools@0.4.2
  - @ngriffin_uk/polychat-library-interactions@0.1.5

## 0.2.2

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
  - @ngriffin_uk/polychat-library-client@0.6.0
  - @ngriffin_uk/polychat-utility-server@0.4.0
  - @ngriffin_uk/polychat-ai-agents@0.4.1
  - @ngriffin_uk/polychat-ai-prompts@0.4.1
  - @ngriffin_uk/polychat-library-interactions@0.1.4
  - @ngriffin_uk/polychat-library-sandbox@0.3.3
  - @ngriffin_uk/polychat-library-tools@0.4.1

## 0.2.1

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
- Updated dependencies [6980de8]
- Updated dependencies [abf8eb7]
- Updated dependencies [7b5038c]
- Updated dependencies [80fee8e]
- Updated dependencies [8b965f6]
- Updated dependencies [0a57f73]
- Updated dependencies [11381a9]
- Updated dependencies [91c7d3d]
- Updated dependencies [7b36da1]
- Updated dependencies [abf8eb7]
- Updated dependencies [80fee8e]
- Updated dependencies [7a9f872]
- Updated dependencies [7accf45]
- Updated dependencies [d7716ff]
  - @ngriffin_uk/polychat-schemas@1.5.0
  - @ngriffin_uk/polychat-utility-core@0.5.0
  - @ngriffin_uk/polychat-library-client@0.5.0
  - @ngriffin_uk/polychat-library-tools@0.4.0
  - @ngriffin_uk/polychat-library-policy@0.4.0
  - @ngriffin_uk/polychat-utility-server@0.3.0
  - @ngriffin_uk/polychat-ai-agents@0.4.0
  - @ngriffin_uk/polychat-ai-prompts@0.4.0
  - @ngriffin_uk/polychat-library-interactions@0.1.3
  - @ngriffin_uk/polychat-library-sandbox@0.3.2

## 0.2.0

### Minor Changes

- c965c69: Sites can borrow colours and fonts from a public reference page. The computer sandbox reads the page's computed background, text, accent colours and font families, and the theme gains an optional custom palette and Google Fonts families that render over the named presets.
- 04c071a: Sites browser verification now fails a Hero that runs past the first desktop screen and copy that touches the screen edge on mobile, and the site prompt asks for a Hero that fits the first viewport.

### Patch Changes

- Updated dependencies [82c133e]
- Updated dependencies [005b9f3]
- Updated dependencies [393652d]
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
  - @ngriffin_uk/polychat-schemas@1.4.0
  - @ngriffin_uk/polychat-library-client@0.4.0
  - @ngriffin_uk/polychat-ai-agents@0.3.0
  - @ngriffin_uk/polychat-library-policy@0.3.0
  - @ngriffin_uk/polychat-ai-prompts@0.3.0
  - @ngriffin_uk/polychat-library-interactions@0.1.2
  - @ngriffin_uk/polychat-library-sandbox@0.3.1
  - @ngriffin_uk/polychat-library-tools@0.3.1
  - @ngriffin_uk/polychat-utility-server@0.2.1

## 0.1.0

### Minor Changes

- 6967a07: Host agent harnesses on Polychat's own ports. The agent worker now runs the Pi and OpenCode harnesses and a Hermes container behind one RPC contract, with models served by the API's OpenAI-compatible `/agents/model` port, workspace tools gated by the permission mode, and every reply streamed into chat as it is generated. OpenAI Agents joins as a remote harness through the same `agent-harness` chat provider. The sandbox worker moves to Sandbox SDK 1.0 with app-owned `Workspace` and `Computer` classes, absorbs the computer worker, and keeps caches and browser profiles with `DirectoryBackup`.

### Patch Changes

- Updated dependencies [6967a07]
  - @ngriffin_uk/polychat-schemas@1.3.0
  - @ngriffin_uk/polychat-library-sandbox@0.3.0
  - @ngriffin_uk/polychat-utility-core@0.3.1

## 0.0.3

### Patch Changes

- 33133cc: Centralise every authored prompt in a catalogue and a retrieval package. `library-prompts-catalogue` holds all prompt text and fragments as data with a validating schema, variables and conditionals; `ai-prompts` retrieves entries by id, task or variant, renders `{{variable}}` templates, and composes the chat, meta-assistant, sandbox, memory, document, agent, sandbox-worker, provider and panel prompts. Hardcoded prompts are removed from `ai-providers` (image styles and guardrail policies), `ai-functions` (task system prompts), `ai-agents`, `schemas` (council member prompts, teammate and platform teammate briefs) and the API and sandbox worker services, which now source their text from the catalogue.
- ece96c4: Add the provider primitives package and move every provider implementation into it. `ProviderLibrary` owns categorised bootstrapping, alias and lifecycle resolution, per-category decorators, and host error mapping, and providers receive a `ProviderRuntime` (`ProviderHost` plus a resolver for sibling providers) instead of importing host modules. Platform credential detection, user-versus-platform API key resolution, and provider fallback move there from the API. `utility-server` holds the server helpers those providers share, and the API and sandbox Workers resolve providers through the library.
- 4968623: Add the sandbox primitives. `library-sandbox` collects the mechanisms the API, sandbox Worker and computer Worker each carried: the dynamic Worker evaluation template and content-addressed code ids, outbound policy with a virtual tools origin, lease fences, HMAC-signed grants, execution control with pause and cancel, output redaction and request helpers. `ai-sandbox` composes them over Cloudflare's Worker Loader into `createEvaluator`, the loopback `OutboundGateway` entrypoint and `createCodeMode`. The API gains the `run_code` tool (backed by the `LOADER` binding) that runs model-written JavaScript in a fresh isolate and routes `tools.<name>(args)` calls back through the function registry. The computer Worker now fences leases and signs screen grants through the library and reports stale leases by code; the sandbox Worker uses the shared execution control, cancellation and redaction, and verifies JWTs with `@ngriffin_uk/auth-jwt` instead of a hand-rolled HS256 check.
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
- Updated dependencies [f933fa8]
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
- Updated dependencies [77a5ee5]
- Updated dependencies [57f8a16]
- Updated dependencies [07290f2]
- Updated dependencies [cb9ddcc]
  - @ngriffin_uk/polychat-schemas@1.2.0
  - @ngriffin_uk/polychat-ai-agents@0.2.0
  - @ngriffin_uk/polychat-library-tools@0.3.0
  - @ngriffin_uk/polychat-ai-prompts@0.2.0
  - @ngriffin_uk/polychat-utility-server@0.2.0
  - @ngriffin_uk/polychat-library-sandbox@0.2.0
  - @ngriffin_uk/polychat-utility-core@0.3.0
  - @ngriffin_uk/polychat-library-client@0.3.0
  - @ngriffin_uk/polychat-library-policy@0.2.0
  - @ngriffin_uk/polychat-library-interactions@0.1.1

## 0.0.2

### Patch Changes

- Updated dependencies [40048e2]
- Updated dependencies [588f262]
- Updated dependencies [ac5b12e]
- Updated dependencies [42c36ea]
- Updated dependencies [e2ffadb]
- Updated dependencies [34728e1]
- Updated dependencies [d841b16]
- Updated dependencies [d841b16]
- Updated dependencies [293b1ca]
- Updated dependencies [7d3c809]
- Updated dependencies [f440eb7]
- Updated dependencies [6334297]
- Updated dependencies [fc4ed91]
- Updated dependencies [0a2d695]
- Updated dependencies [2c14529]
- Updated dependencies [1836aad]
- Updated dependencies [19573b8]
  - @ngriffin_uk/polychat-schemas@1.0.0
  - @ngriffin_uk/polychat-library-client@0.2.0
  - @ngriffin_uk/polychat-library-agent-core@0.2.0
  - @ngriffin_uk/polychat-library-tool-runtime@0.2.0
