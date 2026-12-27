import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const ledgerCurrencyEnum = pgEnum('ledger_currency', ['SPK']);
export const ledgerAccountKindEnum = pgEnum('ledger_account_kind', ['user', 'liability']);
export const cosmeticSlotEnum = pgEnum('cosmetic_slot', [
  'avatar_frame',
  'badge',
  'profile_effect',
  'animated_decoration',
]);
export const catalogStatusEnum = pgEnum('catalog_status', ['draft', 'published', 'archived']);
export const starsOrderStatusEnum = pgEnum('stars_order_status', [
  'created',
  'pending',
  'paid',
  'cancelled',
  'expired',
  'refunded',
  'failed',
  'requires_review',
]);
export const ticketStatusEnum = pgEnum('ticket_status', ['open', 'pending', 'closed']);
export const adminRoleCodeEnum = pgEnum('admin_role_code', [
  'super_admin',
  'finance_admin',
  'moderator',
  'support',
]);
export const userStatusEnum = pgEnum('user_status', ['active', 'restricted']);
export const adminAdjustStatusEnum = pgEnum('admin_adjust_status', [
  'pending_confirm',
  'posted',
  'cancelled',
]);
export const adminGameKindEnum = pgEnum('admin_game_kind', ['rocket', 'duel', 'ball']);
export const tonLedgerAccountKindEnum = pgEnum('ton_ledger_account_kind', [
  'user_available',
  'user_locked',
  'pending_external',
  'platform_treasury',
  'network_fees',
  'round_escrow',
  'platform_fee',
  'jackpot_escrow',
  'marketplace_escrow',
]);

export const giftCustodyStatusEnum = pgEnum('gift_custody_status', [
  'pending',
  'active',
  'listed',
  'auction',
  'swap',
  'locked',
  'transferring',
  'manual_review',
  'withdrawn',
]);
export const giftDepositStatusEnum = pgEnum('gift_deposit_status', [
  'pending',
  'detected',
  'active',
  'manual_review',
  'expired',
  'failed',
]);
export const giftWithdrawalStatusEnum = pgEnum('gift_withdrawal_status', [
  'locked',
  'transferring',
  'done',
  'manual_review',
  'failed',
  'cancelled',
]);
export const giftListingStatusEnum = pgEnum('gift_listing_status', [
  'active',
  'sold',
  'cancelled',
]);
export const giftOfferStatusEnum = pgEnum('gift_offer_status', [
  'pending',
  'accepted',
  'declined',
  'expired',
]);
export const giftSwapStatusEnum = pgEnum('gift_swap_status', [
  'pending',
  'accepted',
  'declined',
  'cancelled',
]);
export const giftAuctionStatusEnum = pgEnum('gift_auction_status', [
  'active',
  'ended',
  'cancelled',
]);
export const giftBidStatusEnum = pgEnum('gift_bid_status', [
  'active',
  'outbid',
  'won',
  'refunded',
]);
export const giftLockReasonEnum = pgEnum('gift_lock_reason', [
  'listing',
  'auction',
  'swap',
  'withdraw',
  'deposit',
]);
export const gameKindEnum = pgEnum('game_kind', ['rocket', 'duel', 'ball']);
export const roundStatusEnum = pgEnum('round_status', [
  'created',
  'open',
  'locked',
  'running',
  'settling',
  'settled',
  'cancelled',
  'failed',
]);
export const duelVisibilityEnum = pgEnum('duel_visibility', ['public', 'private']);
export const duelUiStatusEnum = pgEnum('duel_ui_status', [
  'open',
  'waiting',
  'confirm',
  'locked',
  'running',
  'settling',
  'settled',
  'cancelled',
]);
export const gameStakeStatusEnum = pgEnum('game_stake_status', [
  'reserved',
  'escrowed',
  'settled',
  'refunded',
]);
export const depositStatusEnum = pgEnum('deposit_status', [
  'pending',
  'confirmed',
  'expired',
  'failed',
  'requires_review',
]);
export const withdrawalStatusEnum = pgEnum('withdrawal_status', [
  'reserved',
  'submitted',
  'confirmed',
  'failed',
  'requires_review',
]);
export const tonIncomingStatusEnum = pgEnum('ton_incoming_status', [
  'recorded',
  'credited',
  'unmatched',
  'requires_review',
  'credited_manual',
  'marked_refund',
]);
export const walletOperationKindEnum = pgEnum('wallet_operation_kind', [
  'deposit',
  'withdrawal',
  'game_lock',
  'game_settle',
  'game_refund',
  'marketplace',
]);
export const walletOperationStatusEnum = pgEnum('wallet_operation_status', [
  'pending',
  'success',
  'failed',
]);
export const notificationKindEnum = pgEnum('notification_kind', ['game', 'wallet', 'gift', 'system']);
export const notificationOutboxStatusEnum = pgEnum('notification_outbox_status', [
  'pending',
  'sending',
  'sent',
  'blocked',
  'failed',
  'skipped',
]);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
};

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    telegramId: bigint('telegram_id', { mode: 'number' }).notNull(),
    username: text('username'),
    firstName: text('first_name').notNull(),
    lastName: text('last_name'),
    languageCode: text('language_code'),
    photoUrl: text('photo_url'),
    isPremium: boolean('is_premium').notNull().default(false),
    displayName: text('display_name').notNull(),
    status: userStatusEnum('status').notNull().default('active'),
    restrictionReason: text('restriction_reason'),
    restrictedAt: timestamp('restricted_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [uniqueIndex('users_telegram_id_uidx').on(table.telegramId)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_uidx').on(table.tokenHash),
    index('sessions_user_id_idx').on(table.userId),
  ],
);

export const ledgerAccounts = pgTable(
  'ledger_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    kind: ledgerAccountKindEnum('kind').notNull(),
    currency: ledgerCurrencyEnum('currency').notNull().default('SPK'),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ledger_accounts_code_uidx').on(table.code),
    uniqueIndex('ledger_accounts_user_spk_uidx')
      .on(table.ownerUserId, table.currency)
      .where(sql`${table.kind} = 'user'`),
    check(
      'ledger_accounts_owner_kind',
      sql`(${table.kind} = 'user' AND ${table.ownerUserId} IS NOT NULL) OR (${table.kind} = 'liability' AND ${table.ownerUserId} IS NULL)`,
    ),
  ],
);

export const ledgerTransactions = pgTable(
  'ledger_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessRef: text('business_ref').notNull(),
    currency: ledgerCurrencyEnum('currency').notNull().default('SPK'),
    entryType: text('entry_type').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ledger_transactions_business_ref_uidx').on(table.businessRef),
    index('ledger_transactions_created_at_idx').on(table.createdAt),
  ],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    debit: integer('debit').notNull().default(0),
    credit: integer('credit').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('ledger_entries_transaction_id_idx').on(table.transactionId),
    index('ledger_entries_account_id_idx').on(table.accountId),
    check('ledger_entries_non_negative', sql`${table.debit} >= 0 AND ${table.credit} >= 0`),
    check(
      'ledger_entries_one_side',
      sql`(${table.debit} > 0 AND ${table.credit} = 0) OR (${table.credit} > 0 AND ${table.debit} = 0)`,
    ),
  ],
);

export const spkWallets = pgTable(
  'spk_wallets',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    balance: integer('balance').notNull().default(0),
    version: integer('version').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('spk_wallets_account_id_uidx').on(table.accountId),
    check('spk_wallets_balance_non_negative', sql`${table.balance} >= 0`),
  ],
);

export const spkPackages = pgTable(
  'spk_packages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sku: text('sku').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    spkAmount: integer('spk_amount').notNull(),
    starsPrice: integer('stars_price').notNull(),
    imageUrl: text('image_url'),
    isFeatured: boolean('is_featured').notNull().default(false),
    status: catalogStatusEnum('status').notNull().default('draft'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('spk_packages_sku_uidx').on(table.sku),
    check('spk_packages_amounts_positive', sql`${table.spkAmount} > 0 AND ${table.starsPrice} > 0`),
  ],
);

export const cosmetics = pgTable(
  'cosmetics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    slot: cosmeticSlotEnum('slot').notNull(),
    priceSpk: integer('price_spk').notNull(),
    assetUrl: text('asset_url'),
    assetVersion: integer('asset_version').notNull().default(1),
    status: catalogStatusEnum('status').notNull().default('draft'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cosmetics_slug_uidx').on(table.slug),
    check('cosmetics_price_non_negative', sql`${table.priceSpk} >= 0`),
  ],
);

export const userCosmetics = pgTable(
  'user_cosmetics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => cosmetics.id, { onDelete: 'restrict' }),
    priceSpkSnapshot: integer('price_spk_snapshot').notNull(),
    purchaseTransactionId: uuid('purchase_transaction_id').references(() => ledgerTransactions.id, {
      onDelete: 'restrict',
    }),
    acquiredAt: timestamp('acquired_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('user_cosmetics_user_item_uidx').on(table.userId, table.itemId),
    check('user_cosmetics_price_non_negative', sql`${table.priceSpkSnapshot} >= 0`),
  ],
);

export const userEquipment = pgTable(
  'user_equipment',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    slot: cosmeticSlotEnum('slot').notNull(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => cosmetics.id, { onDelete: 'restrict' }),
    equippedAt: timestamp('equipped_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.slot] })],
);

export const starsOrders = pgTable(
  'stars_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    packageId: uuid('package_id')
      .notNull()
      .references(() => spkPackages.id, { onDelete: 'restrict' }),
    spkAmountSnapshot: integer('spk_amount_snapshot').notNull(),
    starsPriceSnapshot: integer('stars_price_snapshot').notNull(),
    invoicePayload: text('invoice_payload').notNull(),
    invoiceUrl: text('invoice_url'),
    status: starsOrderStatusEnum('status').notNull().default('created'),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('stars_orders_invoice_payload_uidx').on(table.invoicePayload),
    index('stars_orders_user_id_idx').on(table.userId),
    index('stars_orders_status_idx').on(table.status),
    check(
      'stars_orders_snapshots_positive',
      sql`${table.spkAmountSnapshot} > 0 AND ${table.starsPriceSnapshot} > 0`,
    ),
  ],
);

export const starPayments = pgTable(
  'star_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => starsOrders.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    telegramPaymentChargeId: text('telegram_payment_charge_id').notNull(),
    providerPaymentChargeId: text('provider_payment_charge_id'),
    currency: text('currency').notNull().default('XTR'),
    totalAmount: integer('total_amount').notNull(),
    invoicePayload: text('invoice_payload').notNull(),
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown>>().notNull().default({}),
    refundedAt: timestamp('refunded_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('star_payments_charge_id_uidx').on(table.telegramPaymentChargeId),
    index('star_payments_order_id_idx').on(table.orderId),
    check('star_payments_amount_positive', sql`${table.totalAmount} > 0`),
    check('star_payments_currency_xtr', sql`${table.currency} = 'XTR'`),
  ],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id').references(() => starsOrders.id, { onDelete: 'set null' }),
    paymentId: uuid('payment_id').references(() => starPayments.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('payment_events_order_id_idx').on(table.orderId)],
);

export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    orderId: uuid('order_id').references(() => starsOrders.id, { onDelete: 'set null' }),
    paymentId: uuid('payment_id').references(() => starPayments.id, { onDelete: 'set null' }),
    status: ticketStatusEnum('status').notNull().default('open'),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    ...timestamps,
  },
  (table) => [index('tickets_user_id_idx').on(table.userId)],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body').$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [uniqueIndex('idempotency_keys_scope_key_uidx').on(table.scope, table.key)],
);

export const adminUsers = pgTable(
  'admin_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    totpSecretEncrypted: text('totp_secret_encrypted'),
    totpEnabled: boolean('totp_enabled').notNull().default(false),
    disabledAt: timestamp('disabled_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [uniqueIndex('admin_users_email_uidx').on(table.email)],
);

export const adminRoles = pgTable(
  'admin_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: adminRoleCodeEnum('code').notNull(),
    title: text('title').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('admin_roles_code_uidx').on(table.code)],
);

export const adminPermissions = pgTable(
  'admin_permissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    title: text('title').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('admin_permissions_code_uidx').on(table.code)],
);

export const adminRolePermissions = pgTable(
  'admin_role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => adminRoles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => adminPermissions.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })],
);

export const adminUserRoles = pgTable(
  'admin_user_roles',
  {
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => adminRoles.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.adminUserId, table.roleId] })],
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    idleExpiresAt: timestamp('idle_expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('admin_sessions_token_hash_uidx').on(table.tokenHash),
    index('admin_sessions_admin_user_id_idx').on(table.adminUserId),
  ],
);

export const adminLoginLog = pgTable(
  'admin_login_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: uuid('admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    success: boolean('success').notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('admin_login_log_created_at_idx').on(table.createdAt)],
);

export const adminAuditLog = pgTable(
  'admin_audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: uuid('admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resource: text('resource').notNull(),
    resourceId: text('resource_id'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    ip: text('ip'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('admin_audit_log_created_at_idx').on(table.createdAt),
    index('admin_audit_log_admin_user_id_idx').on(table.adminUserId),
  ],
);

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const adminSpkAdjustments = pgTable(
  'admin_spk_adjustments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    direction: text('direction').notNull(),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    status: adminAdjustStatusEnum('status').notNull().default('pending_confirm'),
    confirmRequired: boolean('confirm_required').notNull().default(false),
    confirmedByAdminId: uuid('confirmed_by_admin_id').references(() => adminUsers.id, {
      onDelete: 'restrict',
    }),
    ledgerTransactionId: uuid('ledger_transaction_id').references(() => ledgerTransactions.id, {
      onDelete: 'restrict',
    }),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('admin_spk_adjustments_user_id_idx').on(table.userId),
    index('admin_spk_adjustments_status_idx').on(table.status),
    check('admin_spk_adjustments_amount_positive', sql`${table.amount} > 0`),
    check(
      'admin_spk_adjustments_direction',
      sql`${table.direction} IN ('credit', 'debit')`,
    ),
  ],
);

export const adminGameRounds = pgTable(
  'admin_game_rounds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    game: adminGameKindEnum('game').notNull(),
    publicCode: text('public_code').notNull(),
    status: text('status').notNull(),
    playersCount: integer('players_count').notNull().default(0),
    potNanotons: bigint('pot_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    feeBpsSnapshot: integer('fee_bps_snapshot').notNull().default(400),
    outcomeSummary: text('outcome_summary'),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    settledAt: timestamp('settled_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('admin_game_rounds_public_code_uidx').on(table.publicCode),
    index('admin_game_rounds_game_idx').on(table.game),
    check('admin_game_rounds_pot_non_negative', sql`${table.potNanotons} >= 0`),
  ],
);

export const adminTonOperations = pgTable(
  'admin_ton_operations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    status: text('status').notNull(),
    reference: text('reference').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('admin_ton_operations_reference_uidx').on(table.reference),
    index('admin_ton_operations_created_at_idx').on(table.createdAt),
  ],
);

export const adminGiftItems = pgTable(
  'admin_gift_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    telegramUniqueId: text('telegram_unique_id').notNull(),
    title: text('title').notNull(),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    custodyStatus: text('custody_status').notNull(),
    listingStatus: text('listing_status').notNull().default('none'),
    priceNanotons: bigint('price_nanotons', { mode: 'bigint' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('admin_gift_items_unique_id_uidx').on(table.telegramUniqueId)],
);

export const tonLedgerAccounts = pgTable(
  'ton_ledger_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    kind: tonLedgerAccountKindEnum('kind').notNull(),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ton_ledger_accounts_code_uidx').on(table.code),
    uniqueIndex('ton_ledger_accounts_user_kind_uidx')
      .on(table.ownerUserId, table.kind)
      .where(sql`${table.kind} IN ('user_available', 'user_locked')`),
    check(
      'ton_ledger_accounts_owner_kind',
      sql`(
        (${table.kind} IN ('user_available', 'user_locked') AND ${table.ownerUserId} IS NOT NULL)
        OR (
          ${table.kind} NOT IN ('user_available', 'user_locked')
          AND ${table.ownerUserId} IS NULL
        )
      )`,
    ),
  ],
);

export const tonLedgerTransactions = pgTable(
  'ton_ledger_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessRef: text('business_ref').notNull(),
    entryType: text('entry_type').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ton_ledger_transactions_business_ref_uidx').on(table.businessRef),
    index('ton_ledger_transactions_created_at_idx').on(table.createdAt),
  ],
);

export const tonLedgerEntries = pgTable(
  'ton_ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => tonLedgerTransactions.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => tonLedgerAccounts.id, { onDelete: 'restrict' }),
    debit: bigint('debit', { mode: 'bigint' }).notNull().default(sql`0`),
    credit: bigint('credit', { mode: 'bigint' }).notNull().default(sql`0`),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('ton_ledger_entries_transaction_id_idx').on(table.transactionId),
    index('ton_ledger_entries_account_id_idx').on(table.accountId),
    check('ton_ledger_entries_non_negative', sql`${table.debit} >= 0 AND ${table.credit} >= 0`),
    check(
      'ton_ledger_entries_one_side',
      sql`(${table.debit} > 0 AND ${table.credit} = 0) OR (${table.credit} > 0 AND ${table.debit} = 0)`,
    ),
  ],
);

export const walletAccounts = pgTable(
  'wallet_accounts',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    availableAccountId: uuid('available_account_id')
      .notNull()
      .references(() => tonLedgerAccounts.id, { onDelete: 'restrict' }),
    lockedAccountId: uuid('locked_account_id')
      .notNull()
      .references(() => tonLedgerAccounts.id, { onDelete: 'restrict' }),
    availableNanotons: bigint('available_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    lockedNanotons: bigint('locked_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    tonAddress: text('ton_address'),
    version: integer('version').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('wallet_accounts_available_account_uidx').on(table.availableAccountId),
    uniqueIndex('wallet_accounts_locked_account_uidx').on(table.lockedAccountId),
    check('wallet_accounts_available_non_negative', sql`${table.availableNanotons} >= 0`),
    check('wallet_accounts_locked_non_negative', sql`${table.lockedNanotons} >= 0`),
  ],
);

export const deposits = pgTable(
  'deposits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    creditedNanotons: bigint('credited_nanotons', { mode: 'bigint' }),
    memo: text('memo').notNull(),
    fromAddress: text('from_address'),
    depositAddress: text('deposit_address').notNull(),
    status: depositStatusEnum('status').notNull().default('pending'),
    txHash: text('tx_hash'),
    ledgerTransactionId: uuid('ledger_transaction_id').references(() => tonLedgerTransactions.id, {
      onDelete: 'restrict',
    }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('deposits_memo_uidx').on(table.memo),
    uniqueIndex('deposits_tx_hash_uidx')
      .on(table.txHash)
      .where(sql`${table.txHash} IS NOT NULL`),
    index('deposits_user_id_idx').on(table.userId),
    index('deposits_status_idx').on(table.status),
    check('deposits_amount_positive', sql`${table.amountNanotons} > 0`),
  ],
);

export const withdrawals = pgTable(
  'withdrawals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    networkFeeNanotons: bigint('network_fee_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    destinationAddress: text('destination_address').notNull(),
    status: withdrawalStatusEnum('status').notNull().default('reserved'),
    txHash: text('tx_hash'),
    sendQueryId: text('send_query_id'),
    lastError: text('last_error'),
    reserveLedgerTransactionId: uuid('reserve_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    settleLedgerTransactionId: uuid('settle_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('withdrawals_tx_hash_uidx')
      .on(table.txHash)
      .where(sql`${table.txHash} IS NOT NULL`),
    uniqueIndex('withdrawals_send_query_id_uidx')
      .on(table.sendQueryId)
      .where(sql`${table.sendQueryId} IS NOT NULL`),
    index('withdrawals_user_id_idx').on(table.userId),
    index('withdrawals_status_idx').on(table.status),
    check('withdrawals_amount_positive', sql`${table.amountNanotons} > 0`),
    check('withdrawals_fee_non_negative', sql`${table.networkFeeNanotons} >= 0`),
  ],
);

export const walletOperations = pgTable(
  'wallet_operations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: walletOperationKindEnum('kind').notNull(),
    title: text('title').notNull(),
    deltaAvailableNanotons: bigint('delta_available_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    deltaLockedNanotons: bigint('delta_locked_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    status: walletOperationStatusEnum('status').notNull().default('pending'),
    reference: text('reference'),
    destinationAddress: text('destination_address'),
    depositId: uuid('deposit_id').references(() => deposits.id, { onDelete: 'restrict' }),
    withdrawalId: uuid('withdrawal_id').references(() => withdrawals.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('wallet_operations_user_created_idx').on(table.userId, table.createdAt),
    uniqueIndex('wallet_operations_deposit_uidx')
      .on(table.depositId)
      .where(sql`${table.depositId} IS NOT NULL`),
    uniqueIndex('wallet_operations_withdrawal_uidx')
      .on(table.withdrawalId)
      .where(sql`${table.withdrawalId} IS NOT NULL`),
  ],
);

export const gameRulesVersions = pgTable(
  'game_rules_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    game: gameKindEnum('game').notNull(),
    version: text('version').notNull(),
    title: text('title').notNull(),
    feeBps: integer('fee_bps').notNull().default(400),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('game_rules_versions_game_version_uidx').on(table.game, table.version)],
);

export const gameRounds = pgTable(
  'game_rounds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    game: gameKindEnum('game').notNull(),
    publicCode: text('public_code').notNull(),
    status: roundStatusEnum('status').notNull().default('created'),
    rulesVersionId: uuid('rules_version_id')
      .notNull()
      .references(() => gameRulesVersions.id, { onDelete: 'restrict' }),
    rulesVersion: text('rules_version').notNull(),
    feeBpsSnapshot: integer('fee_bps_snapshot').notNull().default(400),
    commitHash: text('commit_hash').notNull(),
    roundNonce: text('round_nonce').notNull(),
    secretSeed: text('secret_seed').notNull(),
    roll: bigint('roll', { mode: 'bigint' }),
    potNanotons: bigint('pot_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    feeNanotons: bigint('fee_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    prizeNanotons: bigint('prize_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    outcome: jsonb('outcome').$type<Record<string, unknown>>().notNull().default({}),
    escrowAccountId: uuid('escrow_account_id').references(() => tonLedgerAccounts.id, {
      onDelete: 'restrict',
    }),
    crashElapsedMs: integer('crash_elapsed_ms'),
    winningSector: integer('winning_sector'),
    jackpotInNanotons: bigint('jackpot_in_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    lockedAt: timestamp('locked_at', { withTimezone: true, mode: 'date' }),
    runningAt: timestamp('running_at', { withTimezone: true, mode: 'date' }),
    settledAt: timestamp('settled_at', { withTimezone: true, mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
    waitExpiresAt: timestamp('wait_expires_at', { withTimezone: true, mode: 'date' }),
    confirmExpiresAt: timestamp('confirm_expires_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('game_rounds_public_code_uidx').on(table.publicCode),
    uniqueIndex('game_rounds_round_nonce_uidx').on(table.roundNonce),
    index('game_rounds_game_status_idx').on(table.game, table.status),
    index('game_rounds_wait_expires_idx').on(table.waitExpiresAt),
    index('game_rounds_confirm_expires_idx').on(table.confirmExpiresAt),
    uniqueIndex('game_rounds_one_active_shared_uidx')
      .on(table.game)
      .where(
        sql`${table.game} IN ('rocket', 'ball') AND ${table.status} IN ('created', 'open', 'locked', 'running', 'settling')`,
      ),
    check('game_rounds_pot_non_negative', sql`${table.potNanotons} >= 0`),
    check('game_rounds_jackpot_in_non_negative', sql`${table.jackpotInNanotons} >= 0`),
    check(
      'game_rounds_winning_sector',
      sql`${table.winningSector} IS NULL OR (${table.winningSector} >= 1 AND ${table.winningSector} <= 6)`,
    ),
  ],
);

export const duels = pgTable(
  'duels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roundId: uuid('round_id')
      .notNull()
      .references(() => gameRounds.id, { onDelete: 'restrict' }),
    visibility: duelVisibilityEnum('visibility').notNull(),
    uiStatus: duelUiStatusEnum('ui_status').notNull().default('open'),
    creatorUserId: uuid('creator_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    opponentUserId: uuid('opponent_user_id').references(() => users.id, { onDelete: 'restrict' }),
    creatorStakeNanotons: bigint('creator_stake_nanotons', { mode: 'bigint' }).notNull(),
    opponentStakeNanotons: bigint('opponent_stake_nanotons', { mode: 'bigint' }),
    creatorConfirmed: boolean('creator_confirmed').notNull().default(false),
    opponentConfirmed: boolean('opponent_confirmed').notNull().default(false),
    winnerUserId: uuid('winner_user_id').references(() => users.id, { onDelete: 'restrict' }),
    winnerSide: text('winner_side'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('duels_round_id_uidx').on(table.roundId),
    index('duels_visibility_status_idx').on(table.visibility, table.uiStatus),
    index('duels_creator_user_id_idx').on(table.creatorUserId),
    index('duels_opponent_user_id_idx').on(table.opponentUserId),
    check('duels_creator_stake_positive', sql`${table.creatorStakeNanotons} > 0`),
    check(
      'duels_winner_side',
      sql`${table.winnerSide} IS NULL OR ${table.winnerSide} IN ('A', 'B')`,
    ),
  ],
);

export const duelInvites = pgTable(
  'duel_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    duelId: uuid('duel_id')
      .notNull()
      .references(() => duels.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    startParam: text('start_param').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    consumedAt: timestamp('consumed_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('duel_invites_duel_id_uidx').on(table.duelId),
    uniqueIndex('duel_invites_token_uidx').on(table.token),
    uniqueIndex('duel_invites_start_param_uidx').on(table.startParam),
  ],
);

export const duelConfirmations = pgTable(
  'duel_confirmations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    duelId: uuid('duel_id')
      .notNull()
      .references(() => duels.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('duel_confirmations_duel_user_uidx').on(table.duelId, table.userId)],
);

export const gameStakes = pgTable(
  'game_stakes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roundId: uuid('round_id')
      .notNull()
      .references(() => gameRounds.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    status: gameStakeStatusEnum('status').notNull().default('reserved'),
    reserveLedgerTransactionId: uuid('reserve_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    escrowLedgerTransactionId: uuid('escrow_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    settleLedgerTransactionId: uuid('settle_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('game_stakes_round_user_uidx').on(table.roundId, table.userId),
    index('game_stakes_user_id_idx').on(table.userId),
    check('game_stakes_amount_positive', sql`${table.amountNanotons} > 0`),
  ],
);

export const roundSettlements = pgTable(
  'round_settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roundId: uuid('round_id')
      .notNull()
      .references(() => gameRounds.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    stakeNanotons: bigint('stake_nanotons', { mode: 'bigint' }).notNull(),
    payoutNanotons: bigint('payout_nanotons', { mode: 'bigint' }).notNull(),
    feeNanotons: bigint('fee_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    outcome: text('outcome').notNull(),
    ledgerTransactionId: uuid('ledger_transaction_id').references(() => tonLedgerTransactions.id, {
      onDelete: 'restrict',
    }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('round_settlements_round_user_uidx').on(table.roundId, table.userId),
    index('round_settlements_user_id_idx').on(table.userId),
    check('round_settlements_payout_non_negative', sql`${table.payoutNanotons} >= 0`),
  ],
);

export const gameCashouts = pgTable(
  'game_cashouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roundId: uuid('round_id')
      .notNull()
      .references(() => gameRounds.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    multiplierMilli: bigint('multiplier_milli', { mode: 'bigint' }).notNull(),
    elapsedMs: integer('elapsed_ms').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('game_cashouts_round_user_uidx').on(table.roundId, table.userId),
    index('game_cashouts_round_id_idx').on(table.roundId),
    check('game_cashouts_multiplier_min', sql`${table.multiplierMilli} >= 1000`),
    check('game_cashouts_elapsed_non_negative', sql`${table.elapsedMs} >= 0`),
  ],
);

export const ballStakeLegs = pgTable(
  'ball_stake_legs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roundId: uuid('round_id')
      .notNull()
      .references(() => gameRounds.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sector: integer('sector').notNull(),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ball_stake_legs_round_user_sector_uidx').on(table.roundId, table.userId, table.sector),
    index('ball_stake_legs_round_id_idx').on(table.roundId),
    check('ball_stake_legs_sector', sql`${table.sector} >= 1 AND ${table.sector} <= 6`),
    check('ball_stake_legs_amount_positive', sql`${table.amountNanotons} > 0`),
  ],
);

export const jackpotAccounts = pgTable(
  'jackpot_accounts',
  {
    game: gameKindEnum('game').primaryKey(),
    escrowAccountId: uuid('escrow_account_id')
      .notNull()
      .references(() => tonLedgerAccounts.id, { onDelete: 'restrict' }),
    balanceNanotons: bigint('balance_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [check('jackpot_accounts_balance_non_negative', sql`${table.balanceNanotons} >= 0`)],
);

export const realtimeEvents = pgTable(
  'realtime_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channel: text('channel').notNull(),
    seq: integer('seq').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('realtime_events_channel_seq_uidx').on(table.channel, table.seq),
    index('realtime_events_channel_created_idx').on(table.channel, table.createdAt),
  ],
);

export const gifts = pgTable(
  'gifts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    telegramUniqueId: text('telegram_unique_id').notNull(),
    ownedGiftId: text('owned_gift_id'),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    baseName: text('base_name'),
    giftNumber: integer('gift_number'),
    rarity: text('rarity').notNull().default('rare'),
    collectible: boolean('collectible').notNull().default(true),
    limited: boolean('limited').notNull().default(true),
    imageUrl: text('image_url'),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'restrict' }),
    custodyStatus: giftCustodyStatusEnum('custody_status').notNull().default('pending'),
    fromBlockchain: boolean('from_blockchain').notNull().default(false),
    transferStarCount: integer('transfer_star_count'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('gifts_telegram_unique_id_uidx').on(table.telegramUniqueId),
    uniqueIndex('gifts_owned_gift_id_uidx')
      .on(table.ownedGiftId)
      .where(sql`${table.ownedGiftId} IS NOT NULL`),
    index('gifts_owner_user_id_idx').on(table.ownerUserId),
    index('gifts_custody_status_idx').on(table.custodyStatus),
  ],
);

export const giftCustodyEvents = pgTable(
  'gift_custody_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    giftId: uuid('gift_id').references(() => gifts.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    telegramRef: text('telegram_ref'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('gift_custody_events_gift_id_idx').on(table.giftId),
    index('gift_custody_events_created_at_idx').on(table.createdAt),
  ],
);

export const giftLocks = pgTable(
  'gift_locks',
  {
    giftId: uuid('gift_id')
      .primaryKey()
      .references(() => gifts.id, { onDelete: 'restrict' }),
    reason: giftLockReasonEnum('reason').notNull(),
    refId: uuid('ref_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
);

export const giftDeposits = pgTable(
  'gift_deposits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    giftId: uuid('gift_id').references(() => gifts.id, { onDelete: 'restrict' }),
    telegramUniqueId: text('telegram_unique_id').notNull(),
    status: giftDepositStatusEnum('status').notNull().default('pending'),
    lastError: text('last_error'),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('gift_deposits_user_id_idx').on(table.userId),
    index('gift_deposits_status_idx').on(table.status),
    uniqueIndex('gift_deposits_pending_unique_uidx')
      .on(table.telegramUniqueId)
      .where(sql`${table.status} IN ('pending', 'detected', 'manual_review')`),
  ],
);

export const giftWithdrawals = pgTable(
  'gift_withdrawals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    giftId: uuid('gift_id')
      .notNull()
      .references(() => gifts.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    destinationTelegramId: bigint('destination_telegram_id', { mode: 'number' }).notNull(),
    status: giftWithdrawalStatusEnum('status').notNull().default('locked'),
    lastError: text('last_error'),
    transferAttempted: boolean('transfer_attempted').notNull().default(false),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('gift_withdrawals_user_id_idx').on(table.userId),
    index('gift_withdrawals_status_idx').on(table.status),
    uniqueIndex('gift_withdrawals_open_gift_uidx')
      .on(table.giftId)
      .where(sql`${table.status} IN ('locked', 'transferring', 'manual_review')`),
  ],
);

export const giftListings = pgTable(
  'gift_listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    giftId: uuid('gift_id')
      .notNull()
      .references(() => gifts.id, { onDelete: 'restrict' }),
    sellerUserId: uuid('seller_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    priceNanotons: bigint('price_nanotons', { mode: 'bigint' }).notNull(),
    feeBps: integer('fee_bps').notNull(),
    status: giftListingStatusEnum('status').notNull().default('active'),
    views: integer('views').notNull().default(0),
    buyerUserId: uuid('buyer_user_id').references(() => users.id, { onDelete: 'restrict' }),
    settleLedgerTransactionId: uuid('settle_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('gift_listings_active_gift_uidx')
      .on(table.giftId)
      .where(sql`${table.status} = 'active'`),
    index('gift_listings_seller_idx').on(table.sellerUserId),
    index('gift_listings_status_idx').on(table.status),
    check('gift_listings_price_positive', sql`${table.priceNanotons} > 0`),
  ],
);

export const giftOffers = pgTable(
  'gift_offers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => giftListings.id, { onDelete: 'restrict' }),
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    feeBps: integer('fee_bps').notNull(),
    status: giftOfferStatusEnum('status').notNull().default('pending'),
    reserveLedgerTransactionId: uuid('reserve_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    settleLedgerTransactionId: uuid('settle_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    ...timestamps,
  },
  (table) => [
    index('gift_offers_listing_idx').on(table.listingId),
    index('gift_offers_from_user_idx').on(table.fromUserId),
    index('gift_offers_status_idx').on(table.status),
    uniqueIndex('gift_offers_pending_listing_user_uidx')
      .on(table.listingId, table.fromUserId)
      .where(sql`${table.status} = 'pending'`),
    check('gift_offers_amount_positive', sql`${table.amountNanotons} > 0`),
  ],
);

export const giftSwaps = pgTable(
  'gift_swaps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    toUserId: uuid('to_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    offeredGiftId: uuid('offered_gift_id')
      .notNull()
      .references(() => gifts.id, { onDelete: 'restrict' }),
    requestedGiftId: uuid('requested_gift_id')
      .notNull()
      .references(() => gifts.id, { onDelete: 'restrict' }),
    extraNanotons: bigint('extra_nanotons', { mode: 'bigint' }).notNull().default(sql`0`),
    extraPayerUserId: uuid('extra_payer_user_id').references(() => users.id, { onDelete: 'restrict' }),
    status: giftSwapStatusEnum('status').notNull().default('pending'),
    reserveLedgerTransactionId: uuid('reserve_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    ...timestamps,
  },
  (table) => [
    index('gift_swaps_from_user_idx').on(table.fromUserId),
    index('gift_swaps_to_user_idx').on(table.toUserId),
    check('gift_swaps_extra_non_negative', sql`${table.extraNanotons} >= 0`),
    check('gift_swaps_distinct_gifts', sql`${table.offeredGiftId} <> ${table.requestedGiftId}`),
  ],
);

export const giftAuctions = pgTable(
  'gift_auctions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    giftId: uuid('gift_id')
      .notNull()
      .references(() => gifts.id, { onDelete: 'restrict' }),
    sellerUserId: uuid('seller_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    startBidNanotons: bigint('start_bid_nanotons', { mode: 'bigint' }).notNull(),
    minStepNanotons: bigint('min_step_nanotons', { mode: 'bigint' }).notNull(),
    currentBidNanotons: bigint('current_bid_nanotons', { mode: 'bigint' }).notNull(),
    feeBps: integer('fee_bps').notNull(),
    highestBidId: uuid('highest_bid_id'),
    highestBidderUserId: uuid('highest_bidder_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    status: giftAuctionStatusEnum('status').notNull().default('active'),
    endsAt: timestamp('ends_at', { withTimezone: true, mode: 'date' }).notNull(),
    settleLedgerTransactionId: uuid('settle_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('gift_auctions_active_gift_uidx')
      .on(table.giftId)
      .where(sql`${table.status} = 'active'`),
    index('gift_auctions_seller_idx').on(table.sellerUserId),
    index('gift_auctions_status_ends_idx').on(table.status, table.endsAt),
    check('gift_auctions_start_positive', sql`${table.startBidNanotons} > 0`),
    check('gift_auctions_step_positive', sql`${table.minStepNanotons} > 0`),
  ],
);

export const giftBids = pgTable(
  'gift_bids',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    auctionId: uuid('auction_id')
      .notNull()
      .references(() => giftAuctions.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    status: giftBidStatusEnum('status').notNull().default('active'),
    reserveLedgerTransactionId: uuid('reserve_ledger_transaction_id').references(
      () => tonLedgerTransactions.id,
      { onDelete: 'restrict' },
    ),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('gift_bids_auction_idx').on(table.auctionId),
    index('gift_bids_user_idx').on(table.userId),
    check('gift_bids_amount_positive', sql`${table.amountNanotons} > 0`),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: notificationKindEnum('kind').notNull(),
    title: text('title').notNull(),
    preview: text('preview').notNull(),
    body: text('body').notNull(),
    metaLabel: text('meta_label'),
    deepLink: jsonb('deep_link').$type<Record<string, unknown>>().notNull().default({ type: 'none' }),
    businessRef: text('business_ref').notNull(),
    readAt: timestamp('read_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notifications_business_ref_uidx').on(table.businessRef),
    index('notifications_user_created_idx').on(table.userId, table.createdAt),
    index('notifications_user_read_idx').on(table.userId, table.readAt),
  ],
);

export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    telegramId: bigint('telegram_id', { mode: 'number' }).notNull(),
    channel: text('channel').notNull().default('telegram_dm'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: notificationOutboxStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    lastError: text('last_error'),
    telegramMessageId: bigint('telegram_message_id', { mode: 'number' }),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('notification_outbox_notification_uidx').on(table.notificationId),
    index('notification_outbox_status_next_idx').on(table.status, table.nextAttemptAt),
    index('notification_outbox_user_idx').on(table.userId),
  ],
);

export const tonIncomingTransfers = pgTable(
  'ton_incoming_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    txHash: text('tx_hash').notNull(),
    lt: text('lt'),
    depositAddress: text('deposit_address').notNull(),
    fromAddress: text('from_address'),
    toAddress: text('to_address').notNull(),
    amountNanotons: bigint('amount_nanotons', { mode: 'bigint' }).notNull(),
    comment: text('comment'),
    utime: integer('utime').notNull().default(0),
    bounced: boolean('bounced').notNull().default(false),
    status: tonIncomingStatusEnum('status').notNull().default('recorded'),
    reason: text('reason'),
    matchedDepositId: uuid('matched_deposit_id').references(() => deposits.id, { onDelete: 'restrict' }),
    matchedUserId: uuid('matched_user_id').references(() => users.id, { onDelete: 'restrict' }),
    creditedUserId: uuid('credited_user_id').references(() => users.id, { onDelete: 'restrict' }),
    ledgerTransactionId: uuid('ledger_transaction_id').references(() => tonLedgerTransactions.id, {
      onDelete: 'restrict',
    }),
    reviewNote: text('review_note'),
    reviewedByAdminId: uuid('reviewed_by_admin_id').references(() => adminUsers.id, { onDelete: 'restrict' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('ton_incoming_transfers_tx_hash_uidx').on(table.txHash),
    index('ton_incoming_transfers_status_idx').on(table.status),
    index('ton_incoming_transfers_deposit_address_idx').on(table.depositAddress),
    check('ton_incoming_transfers_amount_positive', sql`${table.amountNanotons} > 0`),
  ],
);

export const tonScanCursors = pgTable(
  'ton_scan_cursors',
  {
    address: text('address').notNull(),
    kind: text('kind').notNull(),
    lt: text('lt'),
    hash: text('hash'),
    gap: boolean('gap').notNull().default(false),
    backfillLt: text('backfill_lt'),
    backfillHash: text('backfill_hash'),
    pendingNewestLt: text('pending_newest_lt'),
    pendingNewestHash: text('pending_newest_hash'),
    lastError: text('last_error'),
    lastScanAt: timestamp('last_scan_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.address, table.kind] }),
    check('ton_scan_cursors_kind_check', sql`${table.kind} in ('incoming', 'outgoing')`),
  ],
);

export const ledgerReconcileRuns = pgTable(
  'ledger_reconcile_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    status: text('status').notNull(),
    mismatchCount: integer('mismatch_count').notNull().default(0),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('ledger_reconcile_runs_created_at_idx').on(table.createdAt),
    check('ledger_reconcile_runs_status', sql`${table.status} IN ('ok', 'mismatch')`),
    check('ledger_reconcile_runs_mismatch_non_negative', sql`${table.mismatchCount} >= 0`),
  ],
);
