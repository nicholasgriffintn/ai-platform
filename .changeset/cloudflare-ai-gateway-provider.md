---
"@ngriffin_uk/polychat-ai-providers": minor
"@ngriffin_uk/polychat-library-model-catalogue": minor
"@ngriffin_uk/polychat-schemas": minor
"@ngriffin_uk/polychat-component-models": minor
"@assistant/api": minor
---

Added Cloudflare AI Gateway as a model provider. Set CLOUDFLARE_API_TOKEN to a gateway token from your Cloudflare dashboard, together with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_GATEWAY_ID, and the gateway's models appear in the catalogue with their provider-prefixed IDs.

Requests go through the gateway's OpenAI-compatible universal endpoint, authenticated with the cf-aig-authorization header. Upstream provider credentials are resolved by the gateway itself from its stored credentials or Unified Billing, so no per-provider API keys are needed on this side. Gateway features such as caching, rate limiting and logging apply to every request.
