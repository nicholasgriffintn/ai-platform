---
"@assistant/api": minor
---

Feature flags are now defined in a single registry in code (`APP_FLAGS` in `config/flags.ts`) instead of being scattered across env var checks and a separate task-flags config. Every flag is evaluated through `evaluateFlag(env, key)`, which resolves in order: Flagship (when the `FLAGS` binding is configured), then the environment variable override, then the code default.

All existing flags keep their current env var names and behaviour. The age gate and captcha checks are now async — internal callers have been updated. The `/flags/bootstrap` endpoint only exposes flags marked as `client` exposure; server-operational flags (age gate, captcha, task schedules, Discover sync) are no longer included in the bootstrap response.

A new `discover_background_sync` flag controls whether Discover's scheduled background sync runs. It defaults to on; set `DISCOVER_BACKGROUND_SYNC_ENABLED=false` to disable it (already disabled in the development environment). Manual Discover refreshes are not affected.
