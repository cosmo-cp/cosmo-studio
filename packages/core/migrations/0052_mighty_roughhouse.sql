CREATE TABLE "PowerModeLayout" (
	"id" integer PRIMARY KEY NOT NULL,
	"layout" jsonb NOT NULL,
	"revision" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
