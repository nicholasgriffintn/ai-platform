---
"@ngriffin_uk/polychat-ai-integrations": minor
"@ngriffin_uk/polychat-library-composio": minor
"@ngriffin_uk/polychat-schemas": minor
---

Composio connector catalogue synchronized with upstream (153 toolkits, 20,389 tools) and webhook handling updated for new event types.

The connector catalogue was last synced in October 2026 and has been regenerated. This adds the ElevenLabs and ElevenReader connectors, removes Strava (no longer available upstream), and picks up hundreds of new and updated tools across existing connectors including Vercel, WhatsApp, YouTube, Zendesk, and Supabase.

Two new Composio webhook events are now handled: `composio.connected_account.activated` (marks a reconnected account as active again) and `composio.trigger.disabled` (marks a recipe trigger as errored when Composio disables it upstream). Previously these events were rejected, which could cause silent trigger failures.

Deprecated Composio toolkit versions are now surfaced in logs via the `Composio-Deprecated-Toolkits` response header, giving advance warning before upstream sunsets break connectors.
