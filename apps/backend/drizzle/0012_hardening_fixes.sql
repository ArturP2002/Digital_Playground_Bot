ALTER TABLE "ton_scan_cursors" ADD COLUMN "kind" text DEFAULT 'incoming' NOT NULL;
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" DROP CONSTRAINT "ton_scan_cursors_pkey";
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ALTER COLUMN "lt" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ALTER COLUMN "hash" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ADD COLUMN "backfill_lt" text;
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ADD COLUMN "backfill_hash" text;
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ADD COLUMN "pending_newest_lt" text;
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ADD COLUMN "pending_newest_hash" text;
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ADD CONSTRAINT "ton_scan_cursors_pkey" PRIMARY KEY ("address", "kind");
--> statement-breakpoint
ALTER TABLE "ton_scan_cursors" ADD CONSTRAINT "ton_scan_cursors_kind_check" CHECK ("kind" in ('incoming', 'outgoing'));
