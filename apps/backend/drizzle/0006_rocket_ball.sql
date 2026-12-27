ALTER TYPE "public"."ton_ledger_account_kind" ADD VALUE IF NOT EXISTS 'jackpot_escrow';--> statement-breakpoint
ALTER TABLE "game_rounds" ADD COLUMN IF NOT EXISTS "crash_elapsed_ms" integer;--> statement-breakpoint
ALTER TABLE "game_rounds" ADD COLUMN IF NOT EXISTS "winning_sector" integer;--> statement-breakpoint
ALTER TABLE "game_rounds" ADD COLUMN IF NOT EXISTS "jackpot_in_nanotons" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "game_rounds" ADD CONSTRAINT "game_rounds_jackpot_in_non_negative" CHECK ("game_rounds"."jackpot_in_nanotons" >= 0);--> statement-breakpoint
ALTER TABLE "game_rounds" ADD CONSTRAINT "game_rounds_winning_sector" CHECK ("game_rounds"."winning_sector" IS NULL OR ("game_rounds"."winning_sector" >= 1 AND "game_rounds"."winning_sector" <= 6));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "game_rounds_one_active_shared_uidx" ON "game_rounds" USING btree ("game") WHERE "game_rounds"."game" IN ('rocket', 'ball') AND "game_rounds"."status" IN ('created', 'open', 'locked', 'running', 'settling');--> statement-breakpoint
CREATE TABLE "game_cashouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"multiplier_milli" bigint NOT NULL,
	"elapsed_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_cashouts_multiplier_min" CHECK ("game_cashouts"."multiplier_milli" >= 1000),
	CONSTRAINT "game_cashouts_elapsed_non_negative" CHECK ("game_cashouts"."elapsed_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ball_stake_legs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"sector" integer NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ball_stake_legs_sector" CHECK ("ball_stake_legs"."sector" >= 1 AND "ball_stake_legs"."sector" <= 6),
	CONSTRAINT "ball_stake_legs_amount_positive" CHECK ("ball_stake_legs"."amount_nanotons" > 0)
);
--> statement-breakpoint
CREATE TABLE "jackpot_accounts" (
	"game" "game_kind" PRIMARY KEY NOT NULL,
	"escrow_account_id" uuid NOT NULL,
	"balance_nanotons" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jackpot_accounts_balance_non_negative" CHECK ("jackpot_accounts"."balance_nanotons" >= 0)
);
--> statement-breakpoint
ALTER TABLE "game_cashouts" ADD CONSTRAINT "game_cashouts_round_id_game_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."game_rounds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_cashouts" ADD CONSTRAINT "game_cashouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ball_stake_legs" ADD CONSTRAINT "ball_stake_legs_round_id_game_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."game_rounds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ball_stake_legs" ADD CONSTRAINT "ball_stake_legs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jackpot_accounts" ADD CONSTRAINT "jackpot_accounts_escrow_account_id_ton_ledger_accounts_id_fk" FOREIGN KEY ("escrow_account_id") REFERENCES "public"."ton_ledger_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "game_cashouts_round_user_uidx" ON "game_cashouts" USING btree ("round_id","user_id");--> statement-breakpoint
CREATE INDEX "game_cashouts_round_id_idx" ON "game_cashouts" USING btree ("round_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ball_stake_legs_round_user_sector_uidx" ON "ball_stake_legs" USING btree ("round_id","user_id","sector");--> statement-breakpoint
CREATE INDEX "ball_stake_legs_round_id_idx" ON "ball_stake_legs" USING btree ("round_id");
