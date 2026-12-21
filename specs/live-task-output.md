# Live task output

In task details, offer Show live output only during execution. Opening starts an empty, independent view. Closing or leaving discards it without cancelling work. Keep the last update readable until dismissed. Reopening starts fresh.

Use AI SDK streaming for model and agent runs in TaskExecutionService. Keep completion tools, final comments and workspace locks unchanged. Forward only text deltas to open viewers tied to that execution. Exclude reasoning, prompts and tool arguments. Use the generated Task RPC in both hosts to open, drain and close short-lived memory queues. Bound pending and displayed text, expire abandoned readers and allow a final drain after completion. Keep transient output out of SWR, logs and storage.

Test isolation, cancellation, expiry, final delivery, invalid requests and closing during a read. Verify task controls in Electron. No schema changes or dependencies. Revert renderer and service together to roll back.
