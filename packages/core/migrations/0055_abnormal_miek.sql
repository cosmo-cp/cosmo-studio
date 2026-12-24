ALTER TABLE "Task" ADD COLUMN "schedule" jsonb DEFAULT 'null'::jsonb;--> statement-breakpoint
ALTER TABLE "Task" ADD COLUMN "nextRunAt" timestamp;--> statement-breakpoint
CREATE INDEX "task_next_run_at_idx" ON "Task" USING btree ("nextRunAt");