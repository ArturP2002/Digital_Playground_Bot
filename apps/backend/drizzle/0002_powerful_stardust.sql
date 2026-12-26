ALTER TABLE "star_payments" ADD COLUMN "refunded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stars_orders" ADD COLUMN "invoice_url" text;--> statement-breakpoint
CREATE INDEX "stars_orders_status_idx" ON "stars_orders" USING btree ("status");