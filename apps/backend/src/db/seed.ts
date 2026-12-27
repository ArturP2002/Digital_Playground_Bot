import { eq } from 'drizzle-orm';
import { hashPassword } from '../admin/admin-crypto';
import type { Database } from './client';
import {
  adminGameRounds,
  adminGiftItems,
  adminPermissions,
  adminRolePermissions,
  adminRoles,
  adminTonOperations,
  adminUserRoles,
  adminUsers,
  cosmetics,
  gameRulesVersions,
  jackpotAccounts,
  ledgerAccounts,
  platformSettings,
  spkPackages,
  spkWallets,
  tonLedgerAccounts,
  users,
} from './schema';
import {
  TON_BALL_JACKPOT_CODE,
  TON_MARKETPLACE_ESCROW_CODE,
  TON_NETWORK_FEES_CODE,
  TON_PENDING_EXTERNAL_CODE,
  TON_PLATFORM_FEE_CODE,
  TON_PLATFORM_TREASURY_CODE,
} from '../ton/ton.constants';

export const SPK_LIABILITY_ACCOUNT_CODE = 'SPK.liability';

const ROLE_SEED = [
  { code: 'super_admin' as const, title: 'Супер-админ' },
  { code: 'finance_admin' as const, title: 'Финансовый админ' },
  { code: 'moderator' as const, title: 'Модератор' },
  { code: 'support' as const, title: 'Поддержка' },
];

const PERMISSION_SEED = [
  { code: 'dashboard.read', title: 'Просмотр общей сводки' },
  { code: 'users.read', title: 'Просмотр пользователей' },
  { code: 'users.write', title: 'Изменение пользователей' },
  { code: 'games.read', title: 'Просмотр игр' },
  { code: 'games.maintenance', title: 'Обслуживание и остановка новых раундов' },
  { code: 'finance.read', title: 'Просмотр TON-финансов' },
  { code: 'finance.write', title: 'Ручное зачисление и разбор несопоставленных TON' },
  { code: 'gifts.read', title: 'Просмотр подарков' },
  { code: 'spk.read', title: 'Просмотр SPARK' },
  { code: 'spk.adjust', title: 'Ручные начисления и списания SPARK' },
  { code: 'spk.catalog', title: 'Создание и изменение пакетов и косметики' },
  { code: 'stars.read', title: 'Просмотр Stars-платежей' },
  { code: 'stars.refund', title: 'Возврат Stars' },
  { code: 'support.read', title: 'Просмотр обращений' },
  { code: 'support.write', title: 'Обработка обращений' },
  { code: 'settings.read', title: 'Просмотр настроек' },
  { code: 'settings.write', title: 'Изменение настроек' },
  { code: 'audit.read', title: 'Просмотр журнала действий' },
  { code: 'admin.manage', title: 'Управление администраторами' },
];

const ROLE_PERMISSIONS: Record<(typeof ROLE_SEED)[number]['code'], string[]> = {
  super_admin: PERMISSION_SEED.map((item) => item.code),
  finance_admin: [
    'dashboard.read',
    'users.read',
    'finance.read',
    'finance.write',
    'spk.read',
    'spk.adjust',
    'stars.read',
    'stars.refund',
    'settings.read',
    'audit.read',
  ],
  moderator: ['dashboard.read', 'users.read', 'users.write', 'games.read', 'games.maintenance', 'gifts.read'],
  support: ['dashboard.read', 'users.read', 'support.read', 'support.write', 'spk.read', 'stars.read'],
};

const SETTINGS_SEED: Array<{ key: string; value: unknown }> = [
  { key: 'spk.refund_policy', value: { allow_negative_balance: false, on_spent: 'requires_review' } },
  { key: 'spk.admin_adjust_second_confirm_threshold', value: 5000 },
  { key: 'game_fee_bps', value: 400 },
  { key: 'wallet.min_deposit_nanotons', value: '1000000000' },
  { key: 'wallet.min_withdraw_nanotons', value: '1000000000' },
  { key: 'wallet.deposit_ttl_sec', value: 1800 },
  { key: 'wallet.withdraw_network_fee_nanotons', value: '0' },
  { key: 'games.rocket.maintenance', value: { enabled: false, stop_new_rounds: false, reason: null } },
  { key: 'games.duel.maintenance', value: { enabled: false, stop_new_rounds: false, reason: null } },
  { key: 'games.ball.maintenance', value: { enabled: false, stop_new_rounds: false, reason: null } },
  { key: 'duel.min_stake_nanotons', value: '1000000000' },
  { key: 'duel.wait_timeout_sec', value: 600 },
  { key: 'duel.confirm_timeout_sec', value: 120 },
  { key: 'duel.running_ms', value: 3200 },
  { key: 'rocket.min_stake_nanotons', value: '1000000000' },
  { key: 'rocket.min_players', value: 3 },
  { key: 'rocket.wait_timeout_sec', value: 120 },
  { key: 'rocket.lock_delay_ms', value: 8000 },
  { key: 'rocket.crash_min_ms', value: 1800 },
  { key: 'rocket.crash_max_ms', value: 9000 },
  { key: 'ball.min_stake_per_sector_nanotons', value: '1000000000' },
  { key: 'ball.min_players', value: 2 },
  { key: 'ball.wait_timeout_sec', value: 120 },
  { key: 'ball.lock_delay_ms', value: 8000 },
  { key: 'ball.spin_ms', value: 3200 },
  { key: 'marketplace_fee_bps', value: 0 },
  { key: 'auction_fee_bps', value: 0 },
  { key: 'gifts.min_listing_nanotons', value: '1000000000' },
  { key: 'gifts.offer_ttl_sec', value: 86400 },
  { key: 'gifts.deposit_ttl_sec', value: 86400 },
  { key: 'gifts.auction_default_hours', value: 24 },
  { key: 'gift_transfer_stars_policy', value: { status: 'tbd', pay_from_platform_reserve: false } },
];

const ADMIN_SEED = [
  { email: 'superadmin@digital-playground.local', role: 'super_admin' as const },
  { email: 'finance@digital-playground.local', role: 'finance_admin' as const },
  { email: 'finance2@digital-playground.local', role: 'finance_admin' as const },
  { email: 'moderator@digital-playground.local', role: 'moderator' as const },
  { email: 'support@digital-playground.local', role: 'support' as const },
];

const PACKAGE_SEED = [
  {
    sku: 'starter',
    title: 'Стартовый',
    description: 'Стартовый пакет SPARK для магазина улучшений.',
    spkAmount: 100,
    starsPrice: 50,
    imageUrl: '/assets/spark/package-starter.svg',
    isFeatured: false,
    status: 'published' as const,
    sortOrder: 10,
  },
  {
    sku: 'boost',
    title: 'Усиление',
    description: 'Пакет SPARK для нескольких косметических покупок.',
    spkAmount: 250,
    starsPrice: 110,
    imageUrl: '/assets/spark/package-boost.svg',
    isFeatured: false,
    status: 'published' as const,
    sortOrder: 20,
  },
  {
    sku: 'power',
    title: 'Сила',
    description: 'Популярный пакет SPARK.',
    spkAmount: 600,
    starsPrice: 250,
    imageUrl: '/assets/spark/package-power.svg',
    isFeatured: true,
    status: 'published' as const,
    sortOrder: 30,
  },
  {
    sku: 'ultra',
    title: 'Ультра',
    description: 'Максимальный тестовый пакет SPARK.',
    spkAmount: 1500,
    starsPrice: 1,
    imageUrl: '/assets/spark/package-ultra.svg',
    isFeatured: false,
    status: 'published' as const,
    sortOrder: 40,
  },
];

const COSMETICS_SEED = [
  {
    slug: 'neon-frame',
    title: 'Неоновая рамка',
    description: 'Светящаяся фиолетово-голубая рамка для аватара.',
    slot: 'avatar_frame' as const,
    priceSpk: 300,
    assetUrl: '/assets/cosmetics/neon-frame.svg',
    sortOrder: 10,
  },
  {
    slug: 'cyan-frame',
    title: 'Циановая рамка',
    description: 'Холодное бирюзовое свечение вокруг аватара.',
    slot: 'avatar_frame' as const,
    priceSpk: 250,
    assetUrl: '/assets/cosmetics/cyan-frame.svg',
    sortOrder: 20,
  },
  {
    slug: 'gold-frame',
    title: 'Золотая рамка',
    description: 'Тёплая золотая рамка профиля.',
    slot: 'avatar_frame' as const,
    priceSpk: 600,
    assetUrl: '/assets/cosmetics/gold-frame.svg',
    sortOrder: 30,
  },
  {
    slug: 'legend-title',
    title: 'Титул «Легенда»',
    description: 'Значок рядом с именем игрока.',
    slot: 'badge' as const,
    priceSpk: 400,
    assetUrl: '/assets/cosmetics/legend-title.svg',
    sortOrder: 40,
  },
  {
    slug: 'rocket-badge',
    title: 'Значок «Ракета»',
    description: 'Косметический значок без игровых преимуществ.',
    slot: 'badge' as const,
    priceSpk: 350,
    assetUrl: '/assets/cosmetics/rocket-badge.svg',
    sortOrder: 50,
  },
  {
    slug: 'rocket-effect',
    title: 'Эффект «Ракета»',
    description: 'Декоративный эффект карточки профиля.',
    slot: 'profile_effect' as const,
    priceSpk: 500,
    assetUrl: '/assets/cosmetics/rocket-effect.svg',
    sortOrder: 60,
  },
  {
    slug: 'spark-aura',
    title: 'Аура SPARK',
    description: 'Мягкое неоновое свечение профиля.',
    slot: 'profile_effect' as const,
    priceSpk: 450,
    assetUrl: '/assets/cosmetics/spark-aura.svg',
    sortOrder: 70,
  },
  {
    slug: 'vip-crown',
    title: 'Корона ВИП',
    description: 'Анимированное украшение профиля.',
    slot: 'animated_decoration' as const,
    priceSpk: 750,
    assetUrl: '/assets/cosmetics/vip-crown.svg',
    sortOrder: 80,
  },
  {
    slug: 'light-wings',
    title: 'Крылья света',
    description: 'Светящиеся крылья для карточки профиля.',
    slot: 'animated_decoration' as const,
    priceSpk: 1200,
    assetUrl: '/assets/cosmetics/light-wings.svg',
    sortOrder: 90,
  },
];

export async function seedPlatform(db: Database): Promise<void> {
  await db
    .insert(ledgerAccounts)
    .values({
      code: SPK_LIABILITY_ACCOUNT_CODE,
      kind: 'liability',
      currency: 'SPK',
      ownerUserId: null,
    })
    .onConflictDoNothing({ target: ledgerAccounts.code });

  const tonSystemAccounts = [
    { code: TON_PENDING_EXTERNAL_CODE, kind: 'pending_external' as const },
    { code: TON_PLATFORM_TREASURY_CODE, kind: 'platform_treasury' as const },
    { code: TON_NETWORK_FEES_CODE, kind: 'network_fees' as const },
    { code: TON_PLATFORM_FEE_CODE, kind: 'platform_fee' as const },
    { code: TON_BALL_JACKPOT_CODE, kind: 'jackpot_escrow' as const },
    { code: TON_MARKETPLACE_ESCROW_CODE, kind: 'marketplace_escrow' as const },
  ];
  for (const account of tonSystemAccounts) {
    await db
      .insert(tonLedgerAccounts)
      .values({ code: account.code, kind: account.kind, ownerUserId: null })
      .onConflictDoNothing({ target: tonLedgerAccounts.code });
  }

  for (const role of ROLE_SEED) {
    await db
      .insert(adminRoles)
      .values(role)
      .onConflictDoUpdate({ target: adminRoles.code, set: { title: role.title } });
  }

  for (const permission of PERMISSION_SEED) {
    await db
      .insert(adminPermissions)
      .values(permission)
      .onConflictDoUpdate({
        target: adminPermissions.code,
        set: { title: permission.title },
      });
  }

  const roles = await db.select().from(adminRoles);
  const permissions = await db.select().from(adminPermissions);
  const permissionByCode = new Map(permissions.map((item) => [item.code, item.id]));

  for (const role of roles) {
    const codes = ROLE_PERMISSIONS[role.code];
    for (const code of codes) {
      const permissionId = permissionByCode.get(code);
      if (!permissionId) continue;
      await db
        .insert(adminRolePermissions)
        .values({ roleId: role.id, permissionId })
        .onConflictDoNothing();
    }
  }

  for (const setting of SETTINGS_SEED) {
    const existing = await db
      .select({ key: platformSettings.key })
      .from(platformSettings)
      .where(eq(platformSettings.key, setting.key))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(platformSettings).values({ key: setting.key, value: setting.value });
    }
  }

  for (const pack of PACKAGE_SEED) {
    await db
      .insert(spkPackages)
      .values(pack)
      .onConflictDoUpdate({
        target: spkPackages.sku,
        set: { title: pack.title, description: pack.description },
      });
  }

  for (const item of COSMETICS_SEED) {
    await db
      .insert(cosmetics)
      .values({ ...item, status: 'published', assetVersion: 1 })
      .onConflictDoUpdate({
        target: cosmetics.slug,
        set: { title: item.title, description: item.description },
      });
  }

  await db
    .insert(gameRulesVersions)
    .values({
      game: 'duel',
      version: 'duel-v1',
      title: 'Дуэль, версия 1',
      feeBps: 400,
      active: true,
    })
    .onConflictDoNothing({ target: [gameRulesVersions.game, gameRulesVersions.version] });

  await db
    .insert(gameRulesVersions)
    .values({
      game: 'rocket',
      version: 'rocket-v1',
      title: 'Ракета, версия 1',
      feeBps: 400,
      active: true,
    })
    .onConflictDoNothing({ target: [gameRulesVersions.game, gameRulesVersions.version] });
  await db
    .insert(gameRulesVersions)
    .values({
      game: 'ball',
      version: 'ball-v1',
      title: 'Игра с шаром, версия 1',
      feeBps: 400,
      active: true,
    })
    .onConflictDoNothing({ target: [gameRulesVersions.game, gameRulesVersions.version] });

  const [jackpotAccount] = await db
    .select()
    .from(tonLedgerAccounts)
    .where(eq(tonLedgerAccounts.code, TON_BALL_JACKPOT_CODE))
    .limit(1);
  if (jackpotAccount) {
    await db
      .insert(jackpotAccounts)
      .values({
        game: 'ball',
        escrowAccountId: jackpotAccount.id,
        balanceNanotons: 0n,
      })
      .onConflictDoNothing({ target: jackpotAccounts.game });
  }

  await seedAdminUsers(db);
}

/** Local/dev: пустой NODE_ENV, development или test. */
export function isLocalDevEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = env.NODE_ENV?.trim().toLowerCase() ?? '';
  return nodeEnv === '' || nodeEnv === 'development' || nodeEnv === 'test';
}

/** Demo-данные админки: только local/dev и только по явному флагу. */
export function shouldSeedDemo(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isLocalDevEnv(env)) {
    return false;
  }
  const flag = env.SEED_DEMO?.trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

export async function seedDemo(db: Database, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (!isLocalDevEnv(env)) {
    throw new Error('Demo seed разрешён только в local/dev');
  }
  await seedAdminReadModels(db);
}

async function seedAdminUsers(db: Database): Promise<void> {
  const password = process.env.ADMIN_SEED_PASSWORD?.trim();
  if (!password) {
    return;
  }
  const passwordHash = await hashPassword(password);
  const roles = await db.select().from(adminRoles);
  const roleByCode = new Map(roles.map((role) => [role.code, role.id]));

  for (const item of ADMIN_SEED) {
    const [existing] = await db.select().from(adminUsers).where(eq(adminUsers.email, item.email)).limit(1);
    const admin =
      existing ??
      (
        await db
          .insert(adminUsers)
          .values({ email: item.email, passwordHash })
          .returning()
      )[0];
    if (!admin) continue;
    const roleId = roleByCode.get(item.role);
    if (!roleId) continue;
    await db
      .insert(adminUserRoles)
      .values({ adminUserId: admin.id, roleId })
      .onConflictDoNothing();
  }
}

async function seedAdminReadModels(db: Database): Promise<void> {
  const demoUsers = [
    {
      telegramId: 900001,
      username: 'nova_player',
      firstName: 'Нова',
      displayName: 'Нова',
    },
    {
      telegramId: 900002,
      username: 'orbit_ace',
      firstName: 'Орбита',
      displayName: 'Орбитальный ас',
    },
    {
      telegramId: 900003,
      username: 'gift_keeper',
      firstName: 'Хранитель',
      displayName: 'Хранитель подарков',
    },
  ];

  const userIds: string[] = [];
  for (const demo of demoUsers) {
    const [existing] = await db.select().from(users).where(eq(users.telegramId, demo.telegramId)).limit(1);
    let user = existing;
    if (!user) {
      const [created] = await db
        .insert(users)
        .values({
          telegramId: demo.telegramId,
          username: demo.username,
          firstName: demo.firstName,
          displayName: demo.displayName,
        })
        .returning();
      user = created;
    }
    if (!user) continue;
    if (user.displayName !== demo.displayName || user.firstName !== demo.firstName) {
      const [updated] = await db
        .update(users)
        .set({
          firstName: demo.firstName,
          displayName: demo.displayName,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning();
      user = updated ?? user;
    }
    userIds.push(user.id);

    const accountCode = `SPK.user:${user.id}`;
    await db
      .insert(ledgerAccounts)
      .values({ code: accountCode, kind: 'user', currency: 'SPK', ownerUserId: user.id })
      .onConflictDoNothing({ target: ledgerAccounts.code });
    const [account] = await db.select().from(ledgerAccounts).where(eq(ledgerAccounts.code, accountCode)).limit(1);
    if (account) {
      await db
        .insert(spkWallets)
        .values({ userId: user.id, accountId: account.id, balance: 0 })
        .onConflictDoNothing({ target: spkWallets.userId });
    }
  }

  const rounds = [
    {
      game: 'rocket' as const,
      publicCode: 'R-1001',
      status: 'SETTLED',
      playersCount: 4,
      potNanotons: 4_000_000_000n,
      outcomeSummary: '3 фиксации, выплаты по весам; исход не редактируется',
    },
    {
      game: 'rocket' as const,
      publicCode: 'R-1002',
      status: 'OPEN',
      playersCount: 2,
      potNanotons: 1_500_000_000n,
      outcomeSummary: null,
    },
    {
      game: 'duel' as const,
      publicCode: 'D-2044',
      status: 'SETTLED',
      playersCount: 2,
      potNanotons: 3_000_000_000n,
      outcomeSummary: 'Один случайный исход, шансы пропорциональны ставкам',
    },
    {
      game: 'ball' as const,
      publicCode: 'B-3301',
      status: 'SETTLED',
      playersCount: 6,
      potNanotons: 9_600_000_000n,
      outcomeSummary: 'Победителей нет, фонд перенесён в банк джекпота',
    },
  ];
  for (const round of rounds) {
    await db
      .insert(adminGameRounds)
      .values(round)
      .onConflictDoUpdate({
        target: adminGameRounds.publicCode,
        set: { outcomeSummary: round.outcomeSummary },
      });
  }

  const tonOps = [
    {
      userId: userIds[0] ?? null,
      kind: 'deposit',
      amountNanotons: 5_000_000_000n,
      status: 'confirmed',
      reference: 'ton-dep-1001',
    },
    {
      userId: userIds[1] ?? null,
      kind: 'withdrawal',
      amountNanotons: 1_000_000_000n,
      status: 'pending',
      reference: 'ton-wd-1002',
    },
    {
      userId: userIds[0] ?? null,
      kind: 'game_fee',
      amountNanotons: 160_000_000n,
      status: 'posted',
      reference: 'ton-fee-1003',
    },
  ];
  for (const op of tonOps) {
    await db.insert(adminTonOperations).values(op).onConflictDoNothing({ target: adminTonOperations.reference });
  }

  const gifts = [
    {
      telegramUniqueId: 'tg-gift-10001',
      title: 'Золотая корона',
      ownerUserId: userIds[2] ?? null,
      custodyStatus: 'ACTIVE',
      listingStatus: 'LISTED',
      priceNanotons: 12_000_000_000n,
    },
    {
      telegramUniqueId: 'tg-gift-10002',
      title: 'Золотая корона',
      ownerUserId: userIds[0] ?? null,
      custodyStatus: 'ACTIVE',
      listingStatus: 'none',
      priceNanotons: null,
    },
    {
      telegramUniqueId: 'tg-gift-10003',
      title: 'Неоновая ракета',
      ownerUserId: userIds[1] ?? null,
      custodyStatus: 'MANUAL_REVIEW',
      listingStatus: 'none',
      priceNanotons: null,
    },
  ];
  for (const gift of gifts) {
    await db
      .insert(adminGiftItems)
      .values(gift)
      .onConflictDoUpdate({
        target: adminGiftItems.telegramUniqueId,
        set: { title: gift.title },
      });
  }
}
