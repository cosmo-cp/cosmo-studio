CREATE TABLE "Notification" (
	"id" serial PRIMARY KEY NOT NULL,
	"transition" text NOT NULL,
	"kind" text NOT NULL,
	"attempt" text NOT NULL,
	"chatId" uuid,
	"taskId" uuid,
	"runId" uuid,
	"pending" boolean DEFAULT false NOT NULL,
	"read" boolean DEFAULT false NOT NULL,
	"created" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "Notification_transition_unique" UNIQUE("transition")
);
--> statement-breakpoint
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_chatId_Chat_id_fk" FOREIGN KEY ("chatId") REFERENCES "public"."Chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_taskId_Task_id_fk" FOREIGN KEY ("taskId") REFERENCES "public"."Task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_runId_WorkflowRun_id_fk" FOREIGN KEY ("runId") REFERENCES "public"."WorkflowRun"("id") ON DELETE cascade ON UPDATE no action;