---
"@ngriffin_uk/polychat-ai-models": minor
"@ngriffin_uk/polychat-library-model-catalogue": minor
"@ngriffin_uk/polychat-ai-providers": minor
"@ngriffin_uk/polychat-schemas": minor
---

Model catalogue and provider implementations updated for the January 2027 provider landscape.

**Mistral:** Added Mistral Large 4 (1M context, multimodal, reasoning), Mistral Small 4 (unified instruct/reasoning/coding/vision), Mistral 5 Nano and 5 Flash (open-weight, 1M context), Mistral Multimodal Embed (Clipstral), and Mistral Moderation 2. Removed FIM support from the catalogue and the Mistral provider — Codestral was retired December 31, 2026 and the `/v1/fim/completions` endpoint is no longer available. Added prompt caching costs and reasoning effort configurations.

**OpenAI:** The Responses API is now the default for all text-output OpenAI models. Previously, Chat Completions was the default and the Responses API was opt-in via flags and request conditions. The routing logic is now inverted: models default to the Responses API unless they are explicitly flagged with `requiresChatCompletionsApi` (legacy GPT-4 and o1-family models), produce non-text output (image, audio, realtime — these use dedicated endpoints), or the request sets `use_responses: false`. GPT-6 models keep `requiresResponsesApi` since Chat Completions refuses function calling on them. The redundant `prefersResponsesApiForReasoning` flag and its conditional routing helpers (hosted tool detection, document input detection, function-tools-with-reasoning detection) were removed — all of those features are Responses API features and are now covered by the default. Added GPT-6.3 Astra (audio/video input, persistent reasoning), GPT-6.2 Sol (pro mode replacement for o3-pro), GPT-6.2 Astra, and GPT-Live 1.2. Added long-context pricing thresholds (2x input / 1.5x output above 272K tokens), background completion window pricing tiers, and Ultrafast tier multipliers. Deprecated GPT-Realtime 2 and GPT-Live 1 (retire June 2027) with replacement pointers. Updated GPT Image 2.6 to support SVG and GIF output formats.

**Anthropic:** Added Claude Opus 5.6, Sonnet 5.6, and Fable 5.2 as featured models. Claude 5.x models now default to adaptive thinking with effort levels (low/medium/high/xhigh/max) and have sampling parameters (temperature, top_p) disabled via model capability flags. The provider now falls back to `tool_choice: "auto"` for Claude 5.5+ models, which reject `"any"` and named-tool choices. Added 30-day data retention requirement flags for Opus 5.6+ and Fable/Mythos models. Deprecated Opus 4.5 (retires January 22, 2027) and Sonnet 4.5 (retired November 30, 2026) with replacement pointers. Added Haiku 5.5 pricing ($0.10/$0.50 per 1M).

**Google:** Added Gemini 4 family (Carbon, Helium, Live), Nano Banana 3 (layer decomposition, SVG output, segmentation), Gemini Transcribe 1, and Lyria 4. Added computer use and MCP support flags for Gemini 4 and 3.5+ models. Added xhigh thinking level for Gemini 4 models. Deprecated models with auto-routing (Gemini 2.5 Pro/Flash, 3.5 Flash, 3.6/3.7 Flash, 4 Argon, 3.8 Live, 3.5 Transcribe) now show replacement models and deprecation messages. Updated 3.8 Flash pricing (doubled January 1, 2027).

**Global rules:** Claude 5.x models automatically get adaptive thinking and sampling parameters disabled. GPT-6 models automatically flag as requiring the Responses API. Gemini 4 models flag implicit-only prompt caching. Added strength rules for agents (MCP or computer use capable models). Added Clipstral to embedding detection. Removed the redundant `prefersResponsesApiForReasoning` flag from GPT-6 rules — the Responses API is now the default for all text-output OpenAI models.

**Upstream schema:** Added support for new models.dev fields: `canonical_model_id`, `type` (chat/embedding/image/realtime/reranking/speech/transcription/video), and `provider.recommended_api`.
