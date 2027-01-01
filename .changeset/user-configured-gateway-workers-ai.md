---
"@ngriffin_uk/polychat-ai-providers": minor
"@assistant/api": minor
---

Provider traffic now defaults to direct connections, and Cloudflare AI Gateway and Workers AI are user-configured by default.

**Breaking: AI Gateway routing is opt-in.** Providers that previously proxied through the platform's Cloudflare AI Gateway (including Anthropic, OpenAI, Cohere, Google AI Studio, ElevenLabs, Replicate, Ideogram, Mistral, fal, DeepSeek, xAI, Groq, OpenRouter, Parallel and Cerebras) now connect directly to the provider's public API using the resolved credentials. Platform gateway routing only activates when the operator sets AI_GATEWAY_TOKEN (with the AI binding configured). Users who configure their own AI Gateway in Profile → Providers (account ID, gateway ID, gateway token) have their requests routed through their own gateway instead, billed to their own Cloudflare account.

**Breaking: Workers AI and the AI Gateway provider require configuration.** Workers AI chat and transcription, and the cloudflare-ai-gateway provider, resolve access in a fixed order: the user's own configuration from Profile → Providers first, then platform environment variables, then the wrangler AI binding, and finally a clear configuration error. Users who configure Workers AI (account ID and API token) or their own AI Gateway (account ID, gateway ID, gateway token) are billed to their own Cloudflare account. Operators who want platform-provided access can set the equivalent environment variables (CLOUDFLARE_ACCOUNT_ID with CLOUDFLARE_API_KEY for Workers AI; CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_GATEWAY_ID and CLOUDFLARE_API_TOKEN for the AI Gateway provider), or configure the AI binding in wrangler, which enables both as platform configuration. Without any of these, the models are unavailable. The provider id is now consistently workers-ai (workers remains as an alias).

Single-key providers are unaffected: users configure their API key as before, and requests go directly to the provider.
