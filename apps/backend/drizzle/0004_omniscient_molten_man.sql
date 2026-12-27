CREATE TYPE "public"."deposit_status" AS ENUM('pending', 'confirmed', 'expired', 'failed', 'requires_review');--> statement-breakpoint
CREATE TYPE "public"."ton_ledger_account_kind" AS ENUM('user_available', 'user_locked', 'pending_external', 'platform_treasury', 'network_fees');--> statement-breakpoint
CREATE TYPE "public"."wallet_operation_kind" AS ENUM('deposit', 'withdrawal', 'game_lock', 'game_settle', 'game_refund', 'marketplace');--> statement-breakpoint
CREATE TYPE "public"."wallet_operation_status" AS ENUM('pending', 'success', 'failed');--> statement-breakpoint
CREATE TYPE "public"."withdrawal_status" AS ENUM('reserved', 'submitted', 'confirmed', 'failed', 'requires_review');--> statement-breakpoint
CREATE TABLE "deposits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"credited_nanotons" bigint,
	"memo" text NOT NULL,
	"from_address" text,
	"deposit_address" text NOT NULL,
	"status" "deposit_status" DEFAULT 'pending' NOT NULL,
	"tx_hash" text,
	"ledger_transaction_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposits_amount_positive" CHECK ("deposits"."amount_nanotons" > 0)
);
--> statement-breakpoint
CREATE TABLE "ton_ledger_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"kind" "ton_ledger_account_kind" NOT NULL,
	"owner_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ton_ledger_accounts_owner_kind" CHECK ((
        ("ton_ledger_accounts"."kind" IN ('user_available', 'user_locked') AND "ton_ledger_accounts"."owner_user_id" IS NOT NULL)
        OR ("ton_ledger_accounts"."kind" IN ('pending_external', 'platform_treasury', 'network_fees') AND "ton_ledger_accounts"."owner_user_id" IS NULL)
      ))
);
--> statement-breakpoint
CREATE TABLE "ton_ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"debit" bigint DEFAULT 0 NOT NULL,
	"credit" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ton_ledger_entries_non_negative" CHECK ("ton_ledger_entries"."debit" >= 0 AND "ton_ledger_entries"."credit" >= 0),
	CONSTRAINT "ton_ledger_entries_one_side" CHECK (("ton_ledger_entries"."debit" > 0 AND "ton_ledger_entries"."credit" = 0) OR ("ton_ledger_entries"."credit" > 0 AND "ton_ledger_entries"."debit" = 0))
);
--> statement-breakpoint
CREATE TABLE "ton_ledger_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_ref" text NOT NULL,
	"entry_type" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"available_account_id" uuid NOT NULL,
	"locked_account_id" uuid NOT NULL,
	"available_nanotons" bigint DEFAULT 0 NOT NULL,
	"locked_nanotons" bigint DEFAULT 0 NOT NULL,
	"ton_address" text,
	"version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_accounts_available_non_negative" CHECK ("wallet_accounts"."available_nanotons" >= 0),
	CONSTRAINT "wallet_accounts_locked_non_negative" CHECK ("wallet_accounts"."locked_nanotons" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wallet_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "wallet_operation_kind" NOT NULL,
	"title" text NOT NULL,
	"delta_available_nanotons" bigint DEFAULT 0 NOT NULL,
	"delta_locked_nanotons" bigint DEFAULT 0 NOT NULL,
	"status" "wallet_operation_status" DEFAULT 'pending' NOT NULL,
	"reference" text,
	"destination_address" text,
	"deposit_id" uuid,
	"withdrawal_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "withdrawals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"network_fee_nanotons" bigint DEFAULT 0 NOT NULL,
	"destination_address" text NOT NULL,
	"status" "withdrawal_status" DEFAULT 'reserved' NOT NULL,
	"tx_hash" text,
	"send_query_id" text,
	"last_error" text,
	"reserve_ledger_transaction_id" uuid,
	"settle_ledger_transaction_id" uuid,
	"submitted_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "withdrawals_amount_positive" CHECK ("withdrawals"."amount_nanotons" > 0),
	CONSTRAINT "withdrawals_fee_non_negative" CHECK ("withdrawals"."network_fee_nanotons" >= 0)
);
--> statement-breakpoint
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ton_ledger_accounts" ADD CONSTRAINT "ton_ledger_accounts_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ton_ledger_entries" ADD CONSTRAINT "ton_ledger_entries_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ton_ledger_entries" ADD CONSTRAINT "ton_ledger_entries_account_id_ton_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ton_ledger_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_accounts" ADD CONSTRAINT "wallet_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_accounts" ADD CONSTRAINT "wallet_accounts_available_account_id_ton_ledger_accounts_id_fk" FOREIGN KEY ("available_account_id") REFERENCES "public"."ton_ledger_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_accounts" ADD CONSTRAINT "wallet_accounts_locked_account_id_ton_ledger_accounts_id_fk" FOREIGN KEY ("locked_account_id") REFERENCES "public"."ton_ledger_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_operations" ADD CONSTRAINT "wallet_operations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_operations" ADD CONSTRAINT "wallet_operations_deposit_id_deposits_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposits"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_operations" ADD CONSTRAINT "wallet_operations_withdrawal_id_withdrawals_id_fk" FOREIGN KEY ("withdrawal_id") REFERENCES "public"."withdrawals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_reserve_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("reserve_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_settle_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("settle_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "deposits_memo_uidx" ON "deposits" USING btree ("memo");--> statement-breakpoint
CREATE UNIQUE INDEX "deposits_tx_hash_uidx" ON "deposits" USING btree ("tx_hash") WHERE "deposits"."tx_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "deposits_user_id_idx" ON "deposits" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "deposits_status_idx" ON "deposits" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "ton_ledger_accounts_code_uidx" ON "ton_ledger_accounts" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "ton_ledger_accounts_user_kind_uidx" ON "ton_ledger_accounts" USING btree ("owner_user_id","kind") WHERE "ton_ledger_accounts"."kind" IN ('user_available', 'user_locked');--> statement-breakpoint
CREATE INDEX "ton_ledger_entries_transaction_id_idx" ON "ton_ledger_entries" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "ton_ledger_entries_account_id_idx" ON "ton_ledger_entries" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ton_ledger_transactions_business_ref_uidx" ON "ton_ledger_transactions" USING btree ("business_ref");--> statement-breakpoint
CREATE INDEX "ton_ledger_transactions_created_at_idx" ON "ton_ledger_transactions" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_accounts_available_account_uidx" ON "wallet_accounts" USING btree ("available_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_accounts_locked_account_uidx" ON "wallet_accounts" USING btree ("locked_account_id");--> statement-breakpoint
CREATE INDEX "wallet_operations_user_created_idx" ON "wallet_operations" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_operations_deposit_uidx" ON "wallet_operations" USING btree ("deposit_id") WHERE "wallet_operations"."deposit_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_operations_withdrawal_uidx" ON "wallet_operations" USING btree ("withdrawal_id") WHERE "wallet_operations"."withdrawal_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_tx_hash_uidx" ON "withdrawals" USING btree ("tx_hash") WHERE "withdrawals"."tx_hash" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_send_query_id_uidx" ON "withdrawals" USING btree ("send_query_id") WHERE "withdrawals"."send_query_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "withdrawals_user_id_idx" ON "withdrawals" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "withdrawals_status_idx" ON "withdrawals" USING btree ("status");