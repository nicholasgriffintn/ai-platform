# @ngriffin_uk/polychat-library-composio

## 0.3.0

### Minor Changes

- ac7e99c: Composio connector catalogue synchronized with upstream (153 toolkits, 20,389 tools) and webhook handling updated for new event types.

  The connector catalogue was last synced in October 2026 and has been regenerated. This adds the ElevenLabs and ElevenReader connectors, removes Strava (no longer available upstream), and picks up hundreds of new and updated tools across existing connectors including Vercel, WhatsApp, YouTube, Zendesk, and Supabase.

  Two new Composio webhook events are now handled: `composio.connected_account.activated` (marks a reconnected account as active again) and `composio.trigger.disabled` (marks a recipe trigger as errored when Composio disables it upstream). Previously these events were rejected, which could cause silent trigger failures.

  Deprecated Composio toolkit versions are now surfaced in logs via the `Composio-Deprecated-Toolkits` response header, giving advance warning before upstream sunsets break connectors.

## 0.2.0

### Minor Changes

- 8c4ed1e: Move Composio and the connector provider abstraction out of the API. `library-composio` owns the configured toolkit catalogue, its schema, the session handle contract and the `composio:sync` script, and `ai-integrations` owns the connector provider registry, operation and approval policy, write-outcome classification, API-key executors, the Composio REST and trigger clients, and the Pashi contract, catalogue and client. The API keeps connection authority, approvals, the private file bridge, run lifecycle, persistence and the function tool surfaces, and consumes both packages through `ai-integrations`.
