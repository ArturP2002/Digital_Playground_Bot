ALTER TABLE "cosmetics" ADD COLUMN "asset_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "spk_packages" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "spk_packages" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "spk_packages" ADD COLUMN "is_featured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_cosmetics" ADD COLUMN "purchase_transaction_id" uuid;--> statement-breakpoint
ALTER TABLE "user_cosmetics" ADD CONSTRAINT "user_cosmetics_purchase_transaction_id_ledger_transactions_id_fk" FOREIGN KEY ("purchase_transaction_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_transactions_created_at_idx" ON "ledger_transactions" USING btree ("created_at");