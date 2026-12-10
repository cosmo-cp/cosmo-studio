UPDATE "Message"
SET "workspaceSnapshot" = "workspaceSnapshot" - 'clientMessageId'
WHERE "workspaceSnapshot" ? 'clientMessageId';
