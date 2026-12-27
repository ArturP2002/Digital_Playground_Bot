ALTER TYPE "public"."ton_ledger_account_kind" ADD VALUE IF NOT EXISTS 'marketplace_escrow';--> statement-breakpoint
CREATE TYPE "public"."gift_custody_status" AS ENUM('pending', 'active', 'listed', 'auction', 'swap', 'locked', 'transferring', 'manual_review', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."gift_deposit_status" AS ENUM('pending', 'detected', 'active', 'manual_review', 'expired', 'failed');--> statement-breakpoint
CREATE TYPE "public"."gift_withdrawal_status" AS ENUM('locked', 'transferring', 'done', 'manual_review', 'failed');--> statement-breakpoint
CREATE TYPE "public"."gift_listing_status" AS ENUM('active', 'sold', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."gift_offer_status" AS ENUM('pending', 'accepted', 'declined', 'expired');--> statement-breakpoint
CREATE TYPE "public"."gift_swap_status" AS ENUM('pending', 'accepted', 'declined', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."gift_auction_status" AS ENUM('active', 'ended', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."gift_bid_status" AS ENUM('active', 'outbid', 'won', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."gift_lock_reason" AS ENUM('listing', 'auction', 'swap', 'withdraw', 'deposit');--> statement-breakpoint
CREATE TABLE "gifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telegram_unique_id" text NOT NULL,
	"owned_gift_id" text,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"base_name" text,
	"gift_number" integer,
	"rarity" text DEFAULT 'rare' NOT NULL,
	"collectible" boolean DEFAULT true NOT NULL,
	"limited" boolean DEFAULT true NOT NULL,
	"image_url" text,
	"owner_user_id" uuid,
	"custody_status" "gift_custody_status" DEFAULT 'pending' NOT NULL,
	"from_blockchain" boolean DEFAULT false NOT NULL,
	"transfer_star_count" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_custody_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gift_id" uuid,
	"user_id" uuid,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"telegram_ref" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_locks" (
	"gift_id" uuid PRIMARY KEY NOT NULL,
	"reason" "gift_lock_reason" NOT NULL,
	"ref_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_deposits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"gift_id" uuid,
	"telegram_unique_id" text NOT NULL,
	"status" "gift_deposit_status" DEFAULT 'pending' NOT NULL,
	"last_error" text,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_withdrawals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gift_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"destination_telegram_id" bigint NOT NULL,
	"status" "gift_withdrawal_status" DEFAULT 'locked' NOT NULL,
	"last_error" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gift_id" uuid NOT NULL,
	"seller_user_id" uuid NOT NULL,
	"price_nanotons" bigint NOT NULL,
	"fee_bps" integer NOT NULL,
	"status" "gift_listing_status" DEFAULT 'active' NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"buyer_user_id" uuid,
	"settle_ledger_transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_listings_price_positive" CHECK ("gift_listings"."price_nanotons" > 0)
);
--> statement-breakpoint
CREATE TABLE "gift_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"from_user_id" uuid NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"fee_bps" integer NOT NULL,
	"status" "gift_offer_status" DEFAULT 'pending' NOT NULL,
	"reserve_ledger_transaction_id" uuid,
	"settle_ledger_transaction_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_offers_amount_positive" CHECK ("gift_offers"."amount_nanotons" > 0)
);
--> statement-breakpoint
CREATE TABLE "gift_swaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"offered_gift_id" uuid NOT NULL,
	"requested_gift_id" uuid NOT NULL,
	"extra_nanotons" bigint DEFAULT 0 NOT NULL,
	"extra_payer_user_id" uuid,
	"status" "gift_swap_status" DEFAULT 'pending' NOT NULL,
	"reserve_ledger_transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_swaps_extra_non_negative" CHECK ("gift_swaps"."extra_nanotons" >= 0),
	CONSTRAINT "gift_swaps_distinct_gifts" CHECK ("gift_swaps"."offered_gift_id" <> "gift_swaps"."requested_gift_id")
);
--> statement-breakpoint
CREATE TABLE "gift_auctions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gift_id" uuid NOT NULL,
	"seller_user_id" uuid NOT NULL,
	"start_bid_nanotons" bigint NOT NULL,
	"min_step_nanotons" bigint NOT NULL,
	"current_bid_nanotons" bigint NOT NULL,
	"fee_bps" integer NOT NULL,
	"highest_bid_id" uuid,
	"highest_bidder_user_id" uuid,
	"status" "gift_auction_status" DEFAULT 'active' NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"settle_ledger_transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_auctions_start_positive" CHECK ("gift_auctions"."start_bid_nanotons" > 0),
	CONSTRAINT "gift_auctions_step_positive" CHECK ("gift_auctions"."min_step_nanotons" > 0)
);
--> statement-breakpoint
CREATE TABLE "gift_bids" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auction_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_nanotons" bigint NOT NULL,
	"status" "gift_bid_status" DEFAULT 'active' NOT NULL,
	"reserve_ledger_transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_bids_amount_positive" CHECK ("gift_bids"."amount_nanotons" > 0)
);
--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_custody_events" ADD CONSTRAINT "gift_custody_events_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_custody_events" ADD CONSTRAINT "gift_custody_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_locks" ADD CONSTRAINT "gift_locks_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_deposits" ADD CONSTRAINT "gift_deposits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_deposits" ADD CONSTRAINT "gift_deposits_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_withdrawals" ADD CONSTRAINT "gift_withdrawals_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_withdrawals" ADD CONSTRAINT "gift_withdrawals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_listings" ADD CONSTRAINT "gift_listings_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_listings" ADD CONSTRAINT "gift_listings_seller_user_id_users_id_fk" FOREIGN KEY ("seller_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_listings" ADD CONSTRAINT "gift_listings_buyer_user_id_users_id_fk" FOREIGN KEY ("buyer_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_listings" ADD CONSTRAINT "gift_listings_settle_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("settle_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_offers" ADD CONSTRAINT "gift_offers_listing_id_gift_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."gift_listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_offers" ADD CONSTRAINT "gift_offers_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_offers" ADD CONSTRAINT "gift_offers_reserve_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("reserve_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_offers" ADD CONSTRAINT "gift_offers_settle_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("settle_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_swaps" ADD CONSTRAINT "gift_swaps_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_swaps" ADD CONSTRAINT "gift_swaps_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_swaps" ADD CONSTRAINT "gift_swaps_offered_gift_id_gifts_id_fk" FOREIGN KEY ("offered_gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_swaps" ADD CONSTRAINT "gift_swaps_requested_gift_id_gifts_id_fk" FOREIGN KEY ("requested_gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_swaps" ADD CONSTRAINT "gift_swaps_extra_payer_user_id_users_id_fk" FOREIGN KEY ("extra_payer_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_swaps" ADD CONSTRAINT "gift_swaps_reserve_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("reserve_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_auctions" ADD CONSTRAINT "gift_auctions_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_auctions" ADD CONSTRAINT "gift_auctions_seller_user_id_users_id_fk" FOREIGN KEY ("seller_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_auctions" ADD CONSTRAINT "gift_auctions_highest_bidder_user_id_users_id_fk" FOREIGN KEY ("highest_bidder_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_auctions" ADD CONSTRAINT "gift_auctions_settle_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("settle_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_bids" ADD CONSTRAINT "gift_bids_auction_id_gift_auctions_id_fk" FOREIGN KEY ("auction_id") REFERENCES "public"."gift_auctions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_bids" ADD CONSTRAINT "gift_bids_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_bids" ADD CONSTRAINT "gift_bids_reserve_ledger_transaction_id_ton_ledger_transactions_id_fk" FOREIGN KEY ("reserve_ledger_transaction_id") REFERENCES "public"."ton_ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gifts_telegram_unique_id_uidx" ON "gifts" USING btree ("telegram_unique_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gifts_owned_gift_id_uidx" ON "gifts" USING btree ("owned_gift_id") WHERE "gifts"."owned_gift_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "gifts_owner_user_id_idx" ON "gifts" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "gifts_custody_status_idx" ON "gifts" USING btree ("custody_status");--> statement-breakpoint
CREATE INDEX "gift_custody_events_gift_id_idx" ON "gift_custody_events" USING btree ("gift_id");--> statement-breakpoint
CREATE INDEX "gift_custody_events_created_at_idx" ON "gift_custody_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "gift_deposits_user_id_idx" ON "gift_deposits" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "gift_deposits_status_idx" ON "gift_deposits" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_deposits_pending_unique_uidx" ON "gift_deposits" USING btree ("telegram_unique_id") WHERE "gift_deposits"."status" IN ('pending', 'detected', 'manual_review');--> statement-breakpoint
CREATE INDEX "gift_withdrawals_user_id_idx" ON "gift_withdrawals" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "gift_withdrawals_status_idx" ON "gift_withdrawals" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_withdrawals_open_gift_uidx" ON "gift_withdrawals" USING btree ("gift_id") WHERE "gift_withdrawals"."status" IN ('locked', 'transferring', 'manual_review');--> statement-breakpoint
CREATE UNIQUE INDEX "gift_listings_active_gift_uidx" ON "gift_listings" USING btree ("gift_id") WHERE "gift_listings"."status" = 'active';--> statement-breakpoint
CREATE INDEX "gift_listings_seller_idx" ON "gift_listings" USING btree ("seller_user_id");--> statement-breakpoint
CREATE INDEX "gift_listings_status_idx" ON "gift_listings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "gift_offers_listing_idx" ON "gift_offers" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "gift_offers_from_user_idx" ON "gift_offers" USING btree ("from_user_id");--> statement-breakpoint
CREATE INDEX "gift_offers_status_idx" ON "gift_offers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "gift_swaps_from_user_idx" ON "gift_swaps" USING btree ("from_user_id");--> statement-breakpoint
CREATE INDEX "gift_swaps_to_user_idx" ON "gift_swaps" USING btree ("to_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_auctions_active_gift_uidx" ON "gift_auctions" USING btree ("gift_id") WHERE "gift_auctions"."status" = 'active';--> statement-breakpoint
CREATE INDEX "gift_auctions_seller_idx" ON "gift_auctions" USING btree ("seller_user_id");--> statement-breakpoint
CREATE INDEX "gift_auctions_status_ends_idx" ON "gift_auctions" USING btree ("status","ends_at");--> statement-breakpoint
CREATE INDEX "gift_bids_auction_idx" ON "gift_bids" USING btree ("auction_id");--> statement-breakpoint
CREATE INDEX "gift_bids_user_idx" ON "gift_bids" USING btree ("user_id");
