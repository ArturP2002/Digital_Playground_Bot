ALTER TYPE "public"."gift_withdrawal_status" ADD VALUE IF NOT EXISTS 'cancelled';--> statement-breakpoint
ALTER TABLE "gift_withdrawals" ADD COLUMN IF NOT EXISTS "transfer_attempted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "gift_offers_pending_listing_user_uidx" ON "gift_offers" USING btree ("listing_id", "from_user_id") WHERE "gift_offers"."status" = 'pending';
