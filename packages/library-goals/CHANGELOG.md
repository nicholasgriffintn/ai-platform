# @ngriffin_uk/polychat-library-goals

## 0.1.3

### Patch Changes

- ac7e99c: Messages that begin with a bracket or brace but are not valid JSON keep their text when a conversation is reopened. Goals waiting for you to take over now say so instead of asking for approval, teammate runs start reliably without an existing conversation, and promoting a model alias no longer fails when no approval is needed.

  When you are signed in, models can now use your approximate location, worked out from your network, for questions such as the weather. It is shared with the model provider that handles your request.

  For package users, chat providers now return a typed `ProviderResponse` instead of `any`. Narrow it with `isProviderPayload` or `requireProviderPayload`, or read it with `readProviderText` and `readProviderToolCalls`.

- Updated dependencies [8363b54]
- Updated dependencies [ac7e99c]
- Updated dependencies [146f704]
- Updated dependencies [ac7e99c]
- Updated dependencies [ac7e99c]
- Updated dependencies [74e0fdf]
- Updated dependencies [ac7e99c]
  - @ngriffin_uk/polychat-schemas@2.0.0
  - @ngriffin_uk/polychat-library-tasks@1.0.0

## 0.1.2

### Patch Changes

- Updated dependencies [80afaf2]
  - @ngriffin_uk/polychat-library-tasks@0.3.0
  - @ngriffin_uk/polychat-schemas@1.14.0

## 0.1.1

### Patch Changes

- Updated dependencies [6db7a00]
- Updated dependencies [ece96c4]
- Updated dependencies [33133cc]
- Updated dependencies [b4c0c65]
- Updated dependencies [d3f1df3]
- Updated dependencies [3c23660]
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
- Updated dependencies [6966643]
- Updated dependencies [1e5cafb]
- Updated dependencies [462cbe7]
- Updated dependencies [e4ba666]
- Updated dependencies [6e76041]
- Updated dependencies [d3f1df3]
- Updated dependencies [57f8a16]
- Updated dependencies [07290f2]
- Updated dependencies [cb9ddcc]
  - @ngriffin_uk/polychat-schemas@1.2.0
  - @ngriffin_uk/polychat-library-tasks@0.2.0
