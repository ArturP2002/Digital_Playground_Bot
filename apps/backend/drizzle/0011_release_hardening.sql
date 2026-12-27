CREATE TYPE "public"."ton_incoming_status" AS ENUM('recorded', 'credited', 'unmatched', 'requires_review', 'credited_manual', 'marked_refund');
--> statement-breakpoint
CREATE TABLE "ton_incoming_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tx_hash" text NOT NULL,
	"lt" text,
	"deposit_address" text NOT NULL,
	"from_address" text,
	"to_address" text NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"comment" text,
	"utime" integer DEFAULT 0 NOT NULL,
	"bounced" boolean DEFAULT false NOT NULL,
	"status" "ton_incoming_status" DEFAULT 'recorded' NOT NULL,
	"reason" text,
	"matched_deposit_id" uuid,
	"matched_user_id" uuid,
	"credited_user_id" uuid,
	"ledger_transaction_id" uuid,
	"review_note" text,
	"reviewed_by_admin_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ton_incoming_transfers_amount_positive" CHECK ("amount_nanotons" > 0)
);
--> statement-breakpoint
CREATE TABLE "ton_scan_cursors" (
	"address" text PRIMARY KEY NOT NULL,
	"lt" text NOT NULL,
	"hash" text NOT NULL,
	"gap" boolean DEFAULT false NOT NULL,
	"last_error" text,
	"last_scan_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ton_incoming_transfers" ADD CONSTRAINT "ton_incoming_transfers_matched_deposit_id_deposits_id_fk" FOREIGN KEY ("matched_deposit_id") REFERENCES "public"."deposits"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ton_incoming_transfers" ADD CONSTRAINT "ton_incoming_transfers_matched_user_id_users_id_fk" FOREIGN KEY ("matched_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ton_incoming_transfers" ADD CONSTRAINT "ton_incoming_transfers_credited_user_id_users_id_fk" FOREIGN KEY ("credited_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ton_incoming_transfers" ADD CONSTRAINT "ton_incoming_transfers_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ton_incoming_transfers" ADD CONSTRAINT "ton_incoming_transfers_reviewed_by_admin_id_admin_users_id_fk" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "ton_incoming_transfers_tx_hash_uidx" ON "ton_incoming_transfers" USING btree ("tx_hash");
--> statement-breakpoint
CREATE INDEX "ton_incoming_transfers_status_idx" ON "ton_incoming_transfers" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "ton_incoming_transfers_deposit_address_idx" ON "ton_incoming_transfers" USING btree ("deposit_address");
