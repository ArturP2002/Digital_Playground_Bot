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
