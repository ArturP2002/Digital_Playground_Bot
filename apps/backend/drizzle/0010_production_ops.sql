CREATE TABLE "ledger_reconcile_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text NOT NULL,
	"mismatch_count" integer DEFAULT 0 NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_reconcile_runs_status" CHECK ("status" IN ('ok', 'mismatch')),
	CONSTRAINT "ledger_reconcile_runs_mismatch_non_negative" CHECK ("mismatch_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX "ledger_reconcile_runs_created_at_idx" ON "ledger_reconcile_runs" USING btree ("created_at");
