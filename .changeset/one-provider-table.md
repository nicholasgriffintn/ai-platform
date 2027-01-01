---
"@ngriffin_uk/polychat-ai-providers": minor
"@assistant/api": patch
---

Tool calls now work in non-streaming replies from OpenRouter, Vercel AI Gateway, Fireworks, DeepInfra, GitHub Copilot, Azure OpenAI and the other OpenAI-compatible providers that previously reported an empty response. Vercel AI Gateway, Requesty, Inference.net, Morph and OpenCode use their current API addresses.

Amazon Bedrock models can now call tools and use the results in the rest of the conversation. Kimi for Coding and Thinking Machines models now receive messages and tools in the format they expect, so multi-step tool use works with both.

For package users, `formatMessages` and `formatTextGenerationPrompt` take the chat provider instead of its name, and `formatProviderResponse(provider, data, options)` replaces `ResponseFormatter.formatResponse`.
