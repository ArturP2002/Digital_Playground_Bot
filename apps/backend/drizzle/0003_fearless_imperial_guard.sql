CREATE TYPE "public"."admin_adjust_status" AS ENUM('pending_confirm', 'posted', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."admin_game_kind" AS ENUM('rocket', 'duel', 'ball');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'restricted');--> statement-breakpoint
CREATE TABLE "admin_game_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game" "admin_game_kind" NOT NULL,
	"public_code" text NOT NULL,
	"status" text NOT NULL,
	"players_count" integer DEFAULT 0 NOT NULL,
	"pot_nanotons" bigint DEFAULT 0 NOT NULL,
	"fee_bps_snapshot" integer DEFAULT 400 NOT NULL,
	"outcome_summary" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_game_rounds_pot_non_negative" CHECK ("admin_game_rounds"."pot_nanotons" >= 0)
);
--> statement-breakpoint
CREATE TABLE "admin_gift_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telegram_unique_id" text NOT NULL,
	"title" text NOT NULL,
	"owner_user_id" uuid,
	"custody_status" text NOT NULL,
	"listing_status" text DEFAULT 'none' NOT NULL,
	"price_nanotons" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_spk_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_user_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"amount" integer NOT NULL,
	"reason" text NOT NULL,
	"status" "admin_adjust_status" DEFAULT 'pending_confirm' NOT NULL,
	"confirm_required" boolean DEFAULT false NOT NULL,
	"confirmed_by_admin_id" uuid,
	"ledger_transaction_id" uuid,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone,
	CONSTRAINT "admin_spk_adjustments_amount_positive" CHECK ("admin_spk_adjustments"."amount" > 0),
	CONSTRAINT "admin_spk_adjustments_direction" CHECK ("admin_spk_adjustments"."direction" IN ('credit', 'debit'))
);
--> statement-breakpoint
CREATE TABLE "admin_ton_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"kind" text NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"status" text NOT NULL,
	"reference" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "status" "user_status" DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "restriction_reason" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "restricted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "admin_gift_items" ADD CONSTRAINT "admin_gift_items_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_spk_adjustments" ADD CONSTRAINT "admin_spk_adjustments_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_spk_adjustments" ADD CONSTRAINT "admin_spk_adjustments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_spk_adjustments" ADD CONSTRAINT "admin_spk_adjustments_confirmed_by_admin_id_admin_users_id_fk" FOREIGN KEY ("confirmed_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_spk_adjustments" ADD CONSTRAINT "admin_spk_adjustments_ledger_transaction_id_ledger_transactions_id_fk" FOREIGN KEY ("ledger_transaction_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_ton_operations" ADD CONSTRAINT "admin_ton_operations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "admin_game_rounds_public_code_uidx" ON "admin_game_rounds" USING btree ("public_code");--> statement-breakpoint
CREATE INDEX "admin_game_rounds_game_idx" ON "admin_game_rounds" USING btree ("game");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_gift_items_unique_id_uidx" ON "admin_gift_items" USING btree ("telegram_unique_id");--> statement-breakpoint
CREATE INDEX "admin_spk_adjustments_user_id_idx" ON "admin_spk_adjustments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "admin_spk_adjustments_status_idx" ON "admin_spk_adjustments" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_ton_operations_reference_uidx" ON "admin_ton_operations" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "admin_ton_operations_created_at_idx" ON "admin_ton_operations" USING btree ("created_at");