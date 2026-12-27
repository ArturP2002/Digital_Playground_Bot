import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminAuthController } from './admin/admin-auth.controller';
import { AdminAuthGuard } from './admin/admin-auth.guard';
import { AdminAuthService } from './admin/admin-auth.service';
import { AdminAuditService } from './admin/admin-audit.service';
import { AdminCatalogService } from './admin/admin-catalog.service';
import { AdminController } from './admin/admin.controller';
import { AdminPermissionGuard } from './admin/admin-permission.guard';
import { AdminInvestigationService } from './admin/admin-investigation.service';
import { AdminQueryService } from './admin/admin-query.service';
import { AdminSpkService } from './admin/admin-spk.service';
import { AdminStarsService } from './admin/admin-stars.service';
import { AdminTonFinanceService } from './admin/admin-ton-finance.service';
import { AuthController } from './auth/auth.controller';
import { SessionAuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { IdempotencyInterceptor } from './common/idempotency.interceptor';
import { CosmeticsController } from './cosmetics/cosmetics.controller';
import { CosmeticsService } from './cosmetics/cosmetics.service';
import { DbModule } from './db/db.module';
import { HealthController } from './health.controller';
import { resolveThrottleLimit } from './common/runtime-config';
import { LedgerReconcileScheduler } from './ops/ledger-reconcile.scheduler';
import { LedgerReconcileService } from './ops/ledger-reconcile.service';
import { SpkLedgerService } from './spk/ledger.service';
import { SpkController } from './spk/spk.controller';
import { SpkService } from './spk/spk.service';
import { StarsInternalController } from './stars/stars-internal.controller';
import { InternalTokenGuard } from './stars/stars-internal.guard';
import { StarsRefundController } from './stars/stars-refund.controller';
import { StarsRefundGuard } from './stars/stars-refund.guard';
import { StarsReconcileScheduler } from './stars/stars-reconcile.scheduler';
import { StarsReconcileService } from './stars/stars-reconcile.service';
import { StarsController } from './stars/stars.controller';
import { StarsService } from './stars/stars.service';
import { HttpTelegramStarsClient, TELEGRAM_STARS_CLIENT } from './stars/telegram-stars.client';
import { DuelController } from './games/duel.controller';
import { DuelService } from './games/duel.service';
import { DuelTimeoutScheduler } from './games/duel-timeout.scheduler';
import { BallService } from './games/ball.service';
import { GameFundsService } from './games/game-funds.service';
import { GameRoundsScheduler } from './games/game-rounds.scheduler';
import { GamesController } from './games/games.controller';
import { RocketService } from './games/rocket.service';
import { RoundFairnessService } from './games/round-fairness.service';
import { RealtimeGateway } from './games/realtime.gateway';
import { RealtimeService } from './games/realtime.service';
import { TonDepositScanService } from './ton/ton-deposit-scan.service';
import { TonScanCursorStore } from './ton/ton-scan-cursor.store';
import { TonHotWalletLock } from './ton/ton-hot-wallet.lock';
import { TonLedgerService } from './ton/ton-ledger.service';
import { TonWithdrawService } from './ton/ton-withdraw.service';
import { TonWorkersScheduler } from './ton/ton-workers.scheduler';
import { createTonChainClient } from './ton/ton-chain.client';
import { TON_CHAIN_CLIENT } from './ton/ton.constants';
import { WalletController } from './ton/wallet.controller';
import { WalletService } from './ton/wallet.service';
import { MeController } from './users/me.controller';
import { ProfileController } from './users/profile.controller';
import { ProfileService } from './users/profile.service';
import { UsersService } from './users/users.service';
import { GiftCustodyService } from './gifts/gift-custody.service';
import { GiftsController } from './gifts/gifts.controller';
import { GiftsWorkersScheduler } from './gifts/gifts-workers.scheduler';
import { MarketController } from './gifts/market.controller';
import { MarketplaceService } from './gifts/marketplace.service';
import { createTelegramGiftsClient } from './gifts/telegram-gifts.client';
import { TELEGRAM_GIFTS_CLIENT } from './gifts/gifts.constants';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { TELEGRAM_DM_CLIENT } from './notifications/notifications.constants';
import { NotificationOutboxScheduler } from './notifications/outbox.scheduler';
import { NotificationOutboxService } from './notifications/outbox.service';
import { createTelegramDmClient } from './notifications/telegram-dm.client';

@Module({
  imports: [
    DbModule,
    ThrottlerModule.forRootAsync({
      useFactory: () => [
        {
          ttl: 60_000,
          limit: resolveThrottleLimit(),
        },
      ],
    }),
  ],
  controllers: [
    HealthController,
    AuthController,
    MeController,
    ProfileController,
    WalletController,
    GiftsController,
    MarketController,
    DuelController,
    GamesController,
    SpkController,
    CosmeticsController,
    StarsController,
    NotificationsController,
    StarsInternalController,
    StarsRefundController,
    AdminAuthController,
    AdminController,
  ],
  providers: [
    UsersService,
    ProfileService,
    AuthService,
    SessionAuthGuard,
    InternalTokenGuard,
    StarsRefundGuard,
    SpkLedgerService,
    SpkService,
    TonLedgerService,
    WalletService,
    GiftCustodyService,
    MarketplaceService,
    GiftsWorkersScheduler,
    {
      provide: TELEGRAM_GIFTS_CLIENT,
      useFactory: () => createTelegramGiftsClient(),
    },
    DuelService,
    GameFundsService,
    RocketService,
    BallService,
    RoundFairnessService,
    RealtimeService,
    RealtimeGateway,
    DuelTimeoutScheduler,
    GameRoundsScheduler,
    TonScanCursorStore,
    TonDepositScanService,
    TonHotWalletLock,
    TonWithdrawService,
    TonWorkersScheduler,
    {
      provide: TON_CHAIN_CLIENT,
      useFactory: () => createTonChainClient(),
    },
    CosmeticsService,
    StarsService,
    StarsReconcileService,
    StarsReconcileScheduler,
    AdminAuditService,
    AdminAuthService,
    AdminAuthGuard,
    AdminPermissionGuard,
    AdminQueryService,
    AdminInvestigationService,
    AdminSpkService,
    AdminCatalogService,
    AdminStarsService,
    AdminTonFinanceService,
    NotificationsService,
    NotificationOutboxService,
    NotificationOutboxScheduler,
    LedgerReconcileService,
    LedgerReconcileScheduler,
    {
      provide: TELEGRAM_DM_CLIENT,
      useFactory: () => createTelegramDmClient(),
    },
    {
      provide: TELEGRAM_STARS_CLIENT,
      useFactory: () => new HttpTelegramStarsClient(),
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: IdempotencyInterceptor,
    },
  ],
})
export class AppModule {}
