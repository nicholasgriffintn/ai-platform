---
"@ngriffin_uk/polychat-ai-providers": minor
"@ngriffin_uk/polychat-library-goals": patch
"@assistant/api": patch
"@assistant/app": patch
---

Messages that begin with a bracket or brace but are not valid JSON keep their text when a conversation is reopened. Goals waiting for you to take over now say so instead of asking for approval, teammate runs start reliably without an existing conversation, and promoting a model alias no longer fails when no approval is needed.

When you are signed in, models can now use your approximate location, worked out from your network, for questions such as the weather. It is shared with the model provider that handles your request.

For package users, chat providers now return a typed `ProviderResponse` instead of `any`. Narrow it with `isProviderPayload` or `requireProviderPayload`, or read it with `readProviderText` and `readProviderToolCalls`.
