# One-time task scheduling

The Create Task dialog offers manual start by default and a scheduled start with a local date and time. It shows the timezone used to convert the selection to an absolute UTC instant. The task list and detail show the pending start time, with an overdue label while dispatch is pending. Closing a pending task withdraws its schedule. Existing tasks keep their current start behavior.

## Persistence and dispatch

Core stores a nullable scheduled start timestamp on the task. The migration leaves existing tasks unscheduled. The create API accepts an optional Date in the shared transport and rejects past times. The update API does not accept scheduling fields.

After interrupted-task reconciliation, both runtimes start a shared dispatcher. It checks immediately and every second while the runtime is available. A database query returns due tasks in scheduled order. The dispatcher attempts the existing execution path with a scheduled-start intent. If the workspace lease is busy, the task stays pending and the dispatcher retries. Unrelated workspaces remain eligible. A permanent workspace validation failure is recorded through the task failure path.

A conditional database update moves the pending task to in progress and clears its timestamp in the same write after the workspace lease is acquired. Closing or manually changing the status of a pending task clears its schedule. Manual runs and pipeline handoffs respect a pending schedule. A process stopped before dispatch picks up the overdue task on startup. A process interrupted after dispatch uses existing interrupted-task recovery, which avoids replaying potentially completed side effects.

## Verification

Cover creation and input validation, migration compatibility, due ordering and conditional claims, workspace contention, overdue startup, and renderer payload and status. Exercise both runtime startup paths and use the local CI pipeline before opening the PR.
