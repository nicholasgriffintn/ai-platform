---
"@ngriffin_uk/polychat-ai-providers": minor
"@ngriffin_uk/polychat-library-model-catalogue": minor
"@ngriffin_uk/polychat-schemas": minor
"@ngriffin_uk/polychat-component-models": minor
"@ngriffin_uk/polychat-component-account": minor
"@assistant/api": minor
"@assistant/desktop": minor
---

Added 23 new model providers. SambaNova, SiliconFlow, Novita AI, DigitalOcean, Crusoe, Scaleway, Modal, Venice AI, Phala, OCI Generative AI, Vultr, Tinfoil, NEAR AI, Poe, Eden AI, Helicone, IO.NET and Boundless are available as OpenAI-compatible providers — set their API key and their models appear in the catalogue. Databricks and Snowflake Cortex connect through your workspace host or account identifier alongside the API token. GitLab Duo, IBM watsonx.ai and SAP AI Core are supported with their own sign-in flows: a GitLab token, an IBM Cloud API key with project ID, or an SAP AI Core service key with deployment ID.

OpenAI-compatible provider endpoints can now include environment placeholders in their base URL, so providers whose address depends on your workspace (Databricks, Snowflake) work without code changes. OCI Generative AI defaults to the Chicago region and accepts a base URL override for other regions.

The desktop app can also use Atomic Chat as a local model runtime alongside Ollama, LM Studio and llama.cpp — add it in runtime settings and its locally served models appear in the model picker. LM Studio was already supported as a local runtime.
