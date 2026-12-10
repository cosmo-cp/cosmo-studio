CREATE TABLE "McpOAuthGrant" (
	"server_id" uuid PRIMARY KEY NOT NULL,
	"binding" text NOT NULL,
	"encrypted_grant" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "McpOAuthGrant" ADD CONSTRAINT "McpOAuthGrant_server_id_McpServer_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."McpServer"("id") ON DELETE cascade ON UPDATE no action;