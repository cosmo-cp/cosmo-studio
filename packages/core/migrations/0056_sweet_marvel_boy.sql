CREATE TYPE "public"."workspace_memory_kind" AS ENUM('brief', 'knowledge', 'decision', 'handover');--> statement-breakpoint
CREATE TYPE "public"."workspace_memory_operation" AS ENUM('create', 'edit', 'replace', 'archive', 'restore', 'delete', 'clear', 'relocate', 'unregister');--> statement-breakpoint
CREATE TYPE "public"."workspace_memory_origin" AS ENUM('manual', 'assisted');--> statement-breakpoint
CREATE TYPE "public"."workspace_memory_source_kind" AS ENUM('chat_message', 'task', 'manual');--> statement-breakpoint
CREATE TYPE "public"."workspace_memory_status" AS ENUM('active', 'archived', 'superseded');--> statement-breakpoint
CREATE TABLE "WorkspaceMemoryEntry" (
	"workspaceId" uuid NOT NULL,
	"id" uuid NOT NULL,
	"organizationId" uuid,
	"userId" uuid,
	"kind" "workspace_memory_kind" NOT NULL,
	"status" "workspace_memory_status" DEFAULT 'active' NOT NULL,
	"title" text NOT NULL,
	"body" jsonb NOT NULL,
	"searchText" text DEFAULT '' NOT NULL,
	"origin" "workspace_memory_origin" DEFAULT 'manual' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"sequence" bigint NOT NULL,
	"successorId" uuid,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wm_entry_pk" PRIMARY KEY("workspaceId","id"),
	CONSTRAINT "wm_entry_workspace_sequence_unique" UNIQUE("workspaceId","sequence"),
	CONSTRAINT "wm_entry_version_positive_check" CHECK ("WorkspaceMemoryEntry"."version" >= 1),
	CONSTRAINT "wm_entry_sequence_safe_check" CHECK ("WorkspaceMemoryEntry"."sequence" >= 1 AND "WorkspaceMemoryEntry"."sequence" <= 9007199254740991),
	CONSTRAINT "wm_entry_no_self_successor_check" CHECK ("WorkspaceMemoryEntry"."successorId" IS NULL OR "WorkspaceMemoryEntry"."successorId" <> "WorkspaceMemoryEntry"."id"),
	CONSTRAINT "wm_entry_superseded_decision_only_check" CHECK ("WorkspaceMemoryEntry"."status" <> 'superseded' OR "WorkspaceMemoryEntry"."kind" = 'decision'),
	CONSTRAINT "wm_entry_successor_only_superseded_decision_check" CHECK ("WorkspaceMemoryEntry"."successorId" IS NULL OR ("WorkspaceMemoryEntry"."status" = 'superseded' AND "WorkspaceMemoryEntry"."kind" = 'decision')),
	CONSTRAINT "wm_entry_title_bounds_check" CHECK (char_length(btrim("WorkspaceMemoryEntry"."title")) > 0 AND char_length("WorkspaceMemoryEntry"."title") <= 160)
);
--> statement-breakpoint
CREATE TABLE "WorkspaceMemoryReceipt" (
	"workspaceId" uuid NOT NULL,
	"epoch" uuid NOT NULL,
	"requestId" uuid NOT NULL,
	"operation" "workspace_memory_operation" NOT NULL,
	"requestDigest" text NOT NULL,
	"resultId" uuid,
	"resultVersion" integer,
	"resultRevision" bigint NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	CONSTRAINT "wm_receipt_pk" PRIMARY KEY("workspaceId","requestId"),
	CONSTRAINT "wm_receipt_result_revision_safe_check" CHECK ("WorkspaceMemoryReceipt"."resultRevision" >= 0 AND "WorkspaceMemoryReceipt"."resultRevision" <= 9007199254740991),
	CONSTRAINT "wm_receipt_result_version_positive_check" CHECK ("WorkspaceMemoryReceipt"."resultVersion" IS NULL OR "WorkspaceMemoryReceipt"."resultVersion" >= 1),
	CONSTRAINT "wm_receipt_request_digest_length_check" CHECK (char_length("WorkspaceMemoryReceipt"."requestDigest") = 64)
);
--> statement-breakpoint
CREATE TABLE "WorkspaceMemorySource" (
	"workspaceId" uuid NOT NULL,
	"entryId" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"kind" "workspace_memory_source_kind" NOT NULL,
	"chatId" uuid,
	"messageId" uuid,
	"taskId" uuid,
	"registrationEpoch" uuid NOT NULL,
	"capturedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wm_source_pk" PRIMARY KEY("workspaceId","entryId","ordinal"),
	CONSTRAINT "wm_source_ordinal_range_check" CHECK ("WorkspaceMemorySource"."ordinal" >= 0 AND "WorkspaceMemorySource"."ordinal" <= 31),
	CONSTRAINT "wm_source_identifier_combo_check" CHECK (("WorkspaceMemorySource"."kind" = 'chat_message' AND "WorkspaceMemorySource"."chatId" IS NOT NULL AND "WorkspaceMemorySource"."messageId" IS NOT NULL AND "WorkspaceMemorySource"."taskId" IS NULL) OR ("WorkspaceMemorySource"."kind" = 'task' AND "WorkspaceMemorySource"."taskId" IS NOT NULL AND "WorkspaceMemorySource"."chatId" IS NULL AND "WorkspaceMemorySource"."messageId" IS NULL) OR ("WorkspaceMemorySource"."kind" = 'manual' AND "WorkspaceMemorySource"."chatId" IS NULL AND "WorkspaceMemorySource"."messageId" IS NULL AND "WorkspaceMemorySource"."taskId" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "WorkspaceMemoryState" (
	"workspaceId" uuid PRIMARY KEY NOT NULL,
	"organizationId" uuid,
	"userId" uuid,
	"revision" bigint DEFAULT 0 NOT NULL,
	"nextSequence" bigint DEFAULT 1 NOT NULL,
	"epoch" uuid NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wm_state_revision_safe_check" CHECK ("WorkspaceMemoryState"."revision" >= 0 AND "WorkspaceMemoryState"."revision" <= 9007199254740991),
	CONSTRAINT "wm_state_next_sequence_safe_check" CHECK ("WorkspaceMemoryState"."nextSequence" >= 1 AND "WorkspaceMemoryState"."nextSequence" <= 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "WorkspaceMemoryEntry" ADD CONSTRAINT "WorkspaceMemoryEntry_workspaceId_WorkspaceMemoryState_workspaceId_fk" FOREIGN KEY ("workspaceId") REFERENCES "public"."WorkspaceMemoryState"("workspaceId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WorkspaceMemoryEntry" ADD CONSTRAINT "wm_entry_successor_fk" FOREIGN KEY ("workspaceId","successorId") REFERENCES "public"."WorkspaceMemoryEntry"("workspaceId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WorkspaceMemoryReceipt" ADD CONSTRAINT "WorkspaceMemoryReceipt_workspaceId_WorkspaceMemoryState_workspaceId_fk" FOREIGN KEY ("workspaceId") REFERENCES "public"."WorkspaceMemoryState"("workspaceId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WorkspaceMemorySource" ADD CONSTRAINT "wm_source_entry_fk" FOREIGN KEY ("workspaceId","entryId") REFERENCES "public"."WorkspaceMemoryEntry"("workspaceId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WorkspaceMemoryState" ADD CONSTRAINT "WorkspaceMemoryState_workspaceId_Workspace_id_fk" FOREIGN KEY ("workspaceId") REFERENCES "public"."Workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wm_entry_one_active_brief_idx" ON "WorkspaceMemoryEntry" USING btree ("workspaceId") WHERE "WorkspaceMemoryEntry"."kind" = 'brief' AND "WorkspaceMemoryEntry"."status" = 'active';--> statement-breakpoint
CREATE INDEX "wm_entry_ws_status_kind_seq_idx" ON "WorkspaceMemoryEntry" USING btree ("workspaceId","status","kind","sequence" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "wm_entry_ws_seq_idx" ON "WorkspaceMemoryEntry" USING btree ("workspaceId","sequence" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "wm_entry_successor_idx" ON "WorkspaceMemoryEntry" USING btree ("workspaceId","successorId");--> statement-breakpoint
CREATE INDEX "wm_entry_organization_id_idx" ON "WorkspaceMemoryEntry" USING btree ("organizationId");--> statement-breakpoint
CREATE INDEX "wm_receipt_expires_at_idx" ON "WorkspaceMemoryReceipt" USING btree ("expiresAt");--> statement-breakpoint
CREATE INDEX "wm_source_ws_entry_idx" ON "WorkspaceMemorySource" USING btree ("workspaceId","entryId");--> statement-breakpoint
CREATE INDEX "wm_source_chat_id_idx" ON "WorkspaceMemorySource" USING btree ("chatId");--> statement-breakpoint
CREATE INDEX "wm_source_message_id_idx" ON "WorkspaceMemorySource" USING btree ("messageId");--> statement-breakpoint
CREATE INDEX "wm_source_task_id_idx" ON "WorkspaceMemorySource" USING btree ("taskId");--> statement-breakpoint
CREATE INDEX "wm_state_organization_id_idx" ON "WorkspaceMemoryState" USING btree ("organizationId");