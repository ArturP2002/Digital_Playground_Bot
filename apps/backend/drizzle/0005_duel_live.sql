ALTER TYPE "public"."ton_ledger_account_kind" ADD VALUE IF NOT EXISTS 'round_escrow';--> statement-breakpoint
ALTER TYPE "public"."ton_ledger_account_kind" ADD VALUE IF NOT EXISTS 'platform_fee';--> statement-breakpoint
ALTER TABLE "ton_ledger_accounts" DROP CONSTRAINT "ton_ledger_accounts_owner_kind";--> statement-breakpoint
ALTER TABLE "ton_ledger_accounts" ADD CONSTRAINT "ton_ledger_accounts_owner_kind" CHECK ((
        ("ton_ledger_accounts"."kind" IN ('user_available', 'user_locked') AND "ton_ledger_accounts"."owner_user_id" IS NOT NULL)
        OR ("ton_ledger_accounts"."kind" NOT IN ('user_available', 'user_locked') AND "ton_ledger_accounts"."owner_user_id" IS NULL)
      ));--> statement-breakpoint
CREATE TYPE "public"."game_kind" AS ENUM('rocket', 'duel', 'ball');--> statement-breakpoint
CREATE TYPE "public"."round_status" AS ENUM('created', 'open', 'locked', 'running', 'settling', 'settled', 'cancelled', 'failed');--> statement-breakpoint
CREATE TYPE "public"."duel_visibility" AS ENUM('public', 'private');--> statement-breakpoint
CREATE TYPE "public"."duel_ui_status" AS ENUM('open', 'waiting', 'confirm', 'locked', 'running', 'settling', 'settled', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."game_stake_status" AS ENUM('reserved', 'escrowed', 'settled', 'refunded');--> statement-breakpoint
CREATE TABLE "game_rules_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game" "game_kind" NOT NULL,
	"version" text NOT NULL,
	"title" text NOT NULL,
	"fee_bps" integer DEFAULT 400 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game" "game_kind" NOT NULL,
	"public_code" text NOT NULL,
	"status" "round_status" DEFAULT 'created' NOT NULL,
	"rules_version_id" uuid NOT NULL,
	"rules_version" text NOT NULL,
	"fee_bps_snapshot" integer DEFAULT 400 NOT NULL,
	"commit_hash" text NOT NULL,
	"round_nonce" text NOT NULL,
	"secret_seed" text NOT NULL,
	"roll" bigint,
	"pot_nanotons" bigint DEFAULT 0 NOT NULL,
	"fee_nanotons" bigint DEFAULT 0 NOT NULL,
	"prize_nanotons" bigint DEFAULT 0 NOT NULL,
	"outcome" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"escrow_account_id" uuid,
	"locked_at" timestamp with time zone,
	"running_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"wait_expires_at" timestamp with time zone,
	"confirm_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_rounds_pot_non_negative" CHECK ("game_rounds"."pot_nanotons" >= 0)
);
--> statement-breakpoint
CREATE TABLE "duels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"visibility" "duel_visibility" NOT NULL,
	"ui_status" "duel_ui_status" DEFAULT 'open' NOT NULL,
	"creator_user_id" uuid NOT NULL,
	"opponent_user_id" uuid,
	"creator_stake_nanotons" bigint NOT NULL,
	"opponent_stake_nanotons" bigint,
	"creator_confirmed" boolean DEFAULT false NOT NULL,
	"opponent_confirmed" boolean DEFAULT false NOT NULL,
	"winner_user_id" uuid,
	"winner_side" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "duels_creator_stake_positive" CHECK ("duels"."creator_stake_nanotons" > 0),
	CONSTRAINT "duels_winner_side" CHECK ("duels"."winner_side" IS NULL OR "duels"."winner_side" IN ('A', 'B'))
);
--> statement-breakpoint
CREATE TABLE "duel_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"duel_id" uuid NOT NULL,
	"token" text NOT NULL,
	"start_param" text NOT NULL,
	"expires_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "duel_confirmations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"duel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_stakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"status" "game_stake_status" DEFAULT 'reserved' NOT NULL,
	"reserve_ledger_transaction_id" uuid,
	"escrow_ledger_transaction_id" uuid,
	"settle_ledger_transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_stakes_amount_positive" CHECK ("game_stakes"."amount_nanotons" > 0)
);
--> statement-breakpoint
CREATE TABLE "round_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"stake_nanotons" bigint NOT NULL,
	"payout_nanotons" bigint NOT NULL,
	"fee_nanotons" bigint DEFAULT 0 NOT NULL,
	"outcome" text NOT NULL,
	"ledger_transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "round_settlements_payout_non_negative" CHECK ("round_settlements"."payout_nanotons" >= 0)
);
--> statement-breakpoint
CREATE TABLE "realtime_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel" text NOT NULL,
	"seq" integer NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_rounds" ADD CONSTRAINT "game_rounds_rules_version_id_game_rules_versions_id_fk" FOREIGN KEY ("rules_version_id") REFERENCES "public"."game_rules_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_rounds" ADD CONSTRAINT "game_rounds_escrow_account_id_ton_ledger_accounts_id_fk" FOREIGN KEY ("escrow_account_id") REFERENCES "public"."ton_ledger_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duels" ADD CONSTRAINT "duels_round_id_game_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."game_rounds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duels" ADD CONSTRAINT "duels_creator_user_id_users_id_fk" FOREIGN KEY ("creator_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duels" ADD CONSTRAINT "duels_opponent_user_id_users_id_fk" FOREIGN KEY ("opponent_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duels" ADD CONSTRAINT "duels_winner_user_id_users_id_fk" FOREIGN KEY ("winner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duel_invites" ADD CONSTRAINT "duel_invites_duel_id_duels_id_fk" FOREIGN KEY ("duel_id") REFERENCES "public"."duels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duel_confirmations" ADD CONSTRAINT "duel_confirmations_duel_id_duels_id_fk" FOREIGN KEY ("duel_id") REFERENCES "public"."duels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duel_confirmations" ADD CONSTRAINT "duel_confirmations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_stakes" ADD CONSTRAINT "game_stakes_round_id_game_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."game_rounds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_stakes" ADD CONSTRAINT "game_stakes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_stakes" ADD CONSTRAINT "game_stakes_reserve_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("reserve_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_stakes" ADD CONSTRAINT "game_stakes_escrow_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("escrow_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_stakes" ADD CONSTRAINT "game_stakes_settle_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("settle_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_settlements" ADD CONSTRAINT "round_settlements_round_id_game_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."game_rounds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_settlements" ADD CONSTRAINT "round_settlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_settlements" ADD CONSTRAINT "round_settlements_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "game_rules_versions_game_version_uidx" ON "game_rules_versions" USING btree ("game","version");--> statement-breakpoint
CREATE UNIQUE INDEX "game_rounds_public_code_uidx" ON "game_rounds" USING btree ("public_code");--> statement-breakpoint
CREATE UNIQUE INDEX "game_rounds_round_nonce_uidx" ON "game_rounds" USING btree ("round_nonce");--> statement-breakpoint
CREATE INDEX "game_rounds_game_status_idx" ON "game_rounds" USING btree ("game","status");--> statement-breakpoint
CREATE INDEX "game_rounds_wait_expires_idx" ON "game_rounds" USING btree ("wait_expires_at");--> statement-breakpoint
CREATE INDEX "game_rounds_confirm_expires_idx" ON "game_rounds" USING btree ("confirm_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "duels_round_id_uidx" ON "duels" USING btree ("round_id");--> statement-breakpoint
CREATE INDEX "duels_visibility_status_idx" ON "duels" USING btree ("visibility","ui_status");--> statement-breakpoint
CREATE INDEX "duels_creator_user_id_idx" ON "duels" USING btree ("creator_user_id");--> statement-breakpoint
CREATE INDEX "duels_opponent_user_id_idx" ON "duels" USING btree ("opponent_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "duel_invites_duel_id_uidx" ON "duel_invites" USING btree ("duel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "duel_invites_token_uidx" ON "duel_invites" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "duel_invites_start_param_uidx" ON "duel_invites" USING btree ("start_param");--> statement-breakpoint
CREATE UNIQUE INDEX "duel_confirmations_duel_user_uidx" ON "duel_confirmations" USING btree ("duel_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "game_stakes_round_user_uidx" ON "game_stakes" USING btree ("round_id","user_id");--> statement-breakpoint
CREATE INDEX "game_stakes_user_id_idx" ON "game_stakes" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "round_settlements_round_user_uidx" ON "round_settlements" USING btree ("round_id","user_id");--> statement-breakpoint
CREATE INDEX "round_settlements_user_id_idx" ON "round_settlements" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "realtime_events_channel_seq_uidx" ON "realtime_events" USING btree ("channel","seq");--> statement-breakpoint
CREATE INDEX "realtime_events_channel_created_idx" ON "realtime_events" USING btree ("channel","created_at");
