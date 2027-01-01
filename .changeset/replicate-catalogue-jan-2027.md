---
"@ngriffin_uk/polychat-library-model-catalogue": minor
"@ngriffin_uk/polychat-ai-providers": patch
"@assistant/api": patch
---

The Replicate model catalogue picked up eight new models: Seedance 2.6, Nano Banana 3, FLUX 3.1 Image, Kling 4.5 Preview, Lyria 4, FLUX Video Upscale V2, Seedream 4.5 and Gemini Transcribe 1. They appear in the generation studio alongside the existing Replicate models, with their full input options.

Nano Banana Pro now exposes the `allow_fallback_model` option, which lets it fall back to a backup model when Google's API is at capacity instead of failing with a rate limit error.

Generated media no longer fails early on long video runs: generation polling now waits up to about an hour instead of roughly half an hour, covering 4K and long-form clips. Predictions that Replicate aborts (for example when a deadline is reached before a run starts) are now marked as failed instead of being polled until they time out.

The data retention note for Replicate models now reflects Replicate's actual policy: prediction inputs and outputs are deleted automatically after about an hour, so generated media should be treated as transient until saved.
