---
"@ngriffin_uk/polychat-library-tasks": major
"@ngriffin_uk/polychat-ai-workflows": major
"@ngriffin_uk/polychat-schemas": major
"@assistant/api": patch
---

Background tasks recover more reliably. A task that fails on its last attempt now always runs its clean-up, and a large OCR batch resumes from the step it reached instead of starting its current check again.

For package users, `library-tasks` no longer exports `settleTaskFailure`, `settleTaskSuccess`, `finalFailureError`, `TaskSettlement` or `SettleTaskOptions`; let your workflow engine own retries. Durable steps in `ai-workflows` gain `sleep(name, seconds)`, which hosts that supply their own `TaskSteps` must implement, and `createWorkflows` takes an optional cron type. `schemas` no longer exports `taskExecutionSchema` or `TaskExecution`; use `adminTaskStepSchema`.
