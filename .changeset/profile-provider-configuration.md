---
"@ngriffin_uk/polychat-ai-providers": minor
"@assistant/api": minor
---

Providers that need several connection values — Databricks, Snowflake Cortex, watsonx, SAP AI Core and Cloudflare AI Gateway — can now be configured end to end from Profile → Providers. The configuration dialog asks for each required value (workspace URL, account identifier, project ID and so on) alongside the secret, stores everything encrypted, and remembers the non-secret values when you return to edit. Leaving a secret field blank when updating keeps the saved value.

Provider names in the list now show their proper display labels instead of raw identifiers. Providers configured with a single API key are unchanged, and previously saved keys keep working.
