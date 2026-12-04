ALTER TABLE "Task" ADD COLUMN "scheduledAt" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "task_scheduled_at_idx" ON "Task" USING btree ("scheduledAt");