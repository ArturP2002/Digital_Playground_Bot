import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, gte, isNull, or, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  adminLoginLog,
  adminPermissions,
  adminRolePermissions,
  adminRoles,
  adminSessions,
  adminUserRoles,
  adminUsers,
} from '../db/schema';
import {
  buildOtpAuthUrl,
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  hashPassword,
  hashToken,
  randomToken,
  signChallenge,
  verifyChallenge,
  verifyPassword,
  verifyTotpCode,
} from './admin-crypto';
import { roleRequiresTwoFactor, type AdminPermission, type AdminRoleCode } from './admin.constants';
import { AdminAuditService } from './admin-audit.service';

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  sessionId: string;
  roles: AdminRoleCode[];
  permissions: AdminPermission[];
  totpEnabled: boolean;
}

interface ChallengePayload {
  sub: string;
  purpose: 'totp' | 'setup';
  exp: number;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;

@Injectable()
export class AdminAuthService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AdminAuditService) private readonly audit: AdminAuditService,
  ) {}

  async login(emailRaw: string, password: string, meta: { ip?: string; userAgent?: string }) {
    this.assertSecrets();
    const email = emailRaw.trim().toLowerCase();
    await this.assertNotRateLimited(email, meta.ip);

    const [admin] = await this.db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
    const passwordOk = admin ? await verifyPassword(password, admin.passwordHash) : false;
    const disabled = Boolean(admin?.disabledAt);

    if (!admin || !passwordOk || disabled) {
      await this.logLogin(admin?.id ?? null, email, false, meta);
      throw new ApiException(401, 'UNAUTHORIZED', 'Неверный логин или пароль.');
    }

    const access = await this.loadAccess(admin.id);

    if (roleRequiresTwoFactor(access.roles)) {
      if (!admin.totpEnabled || !admin.totpSecretEncrypted) {
        const secret = admin.totpSecretEncrypted
          ? decryptSecret(admin.totpSecretEncrypted)
          : generateTotpSecret();
        if (!admin.totpSecretEncrypted) {
          await this.db
            .update(adminUsers)
            .set({ totpSecretEncrypted: encryptSecret(secret), totpEnabled: false, updatedAt: new Date() })
            .where(eq(adminUsers.id, admin.id));
        }
        return {
          status: 'totp_setup_required' as const,
          challenge_token: this.issueChallenge(admin.id, 'setup'),
          secret,
          otpauth_url: buildOtpAuthUrl(admin.email, secret),
        };
      }

      return {
        status: 'totp_required' as const,
        challenge_token: this.issueChallenge(admin.id, 'totp'),
      };
    }

    await this.logLogin(admin.id, email, true, meta);
    return this.issueSession(admin.id, meta);
  }

  async completeTotp(challengeToken: string, code: string, meta: { ip?: string; userAgent?: string }) {
    this.assertSecrets();
    const challenge = verifyChallenge<ChallengePayload>(challengeToken);
    if (!challenge || (challenge.purpose !== 'totp' && challenge.purpose !== 'setup')) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Сессия подтверждения истекла. Войдите снова.');
    }

    const [admin] = await this.db.select().from(adminUsers).where(eq(adminUsers.id, challenge.sub)).limit(1);
    if (!admin || admin.disabledAt || !admin.totpSecretEncrypted) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Сессия подтверждения недействительна.');
    }

    const secret = decryptSecret(admin.totpSecretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      await this.logLogin(admin.id, admin.email, false, meta);
      throw new ApiException(401, 'UNAUTHORIZED', 'Неверный код подтверждения.');
    }

    if (challenge.purpose === 'setup') {
      await this.db
        .update(adminUsers)
        .set({ totpEnabled: true, updatedAt: new Date() })
        .where(eq(adminUsers.id, admin.id));
      await this.audit.record({
        adminUserId: admin.id,
        action: 'admin.totp.enable',
        resource: 'admin_user',
        resourceId: admin.id,
        ip: meta.ip,
      });
    }

    await this.logLogin(admin.id, admin.email, true, meta);
    return this.issueSession(admin.id, meta);
  }

  async resolveSession(token: string): Promise<AuthenticatedAdmin> {
    const tokenHash = hashToken(token);
    const now = new Date();
    const [row] = await this.db
      .select({
        session: adminSessions,
        admin: adminUsers,
      })
      .from(adminSessions)
      .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.adminUserId))
      .where(
        and(
          eq(adminSessions.tokenHash, tokenHash),
          isNull(adminSessions.revokedAt),
          gt(adminSessions.expiresAt, now),
        ),
      )
      .limit(1);

    if (!row || row.admin.disabledAt) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Сессия администратора недействительна или истекла.');
    }
    if (row.session.idleExpiresAt.getTime() <= now.getTime()) {
      await this.db
        .update(adminSessions)
        .set({ revokedAt: now })
        .where(eq(adminSessions.id, row.session.id));
      throw new ApiException(401, 'UNAUTHORIZED', 'Сессия истекла из-за бездействия.');
    }

    const idleSec = Number(process.env.ADMIN_IDLE_TIMEOUT_SEC || 1800);
    await this.db
      .update(adminSessions)
      .set({
        lastSeenAt: now,
        idleExpiresAt: new Date(now.getTime() + idleSec * 1000),
      })
      .where(eq(adminSessions.id, row.session.id));

    const access = await this.loadAccess(row.admin.id);
    return {
      id: row.admin.id,
      email: row.admin.email,
      sessionId: row.session.id,
      roles: access.roles,
      permissions: access.permissions,
      totpEnabled: row.admin.totpEnabled,
    };
  }

  async logout(admin: AuthenticatedAdmin, ip?: string) {
    await this.db
      .update(adminSessions)
      .set({ revokedAt: new Date() })
      .where(eq(adminSessions.id, admin.sessionId));
    await this.audit.record({
      adminUserId: admin.id,
      action: 'admin.logout',
      resource: 'admin_session',
      resourceId: admin.sessionId,
      ip,
    });
    return { revoked: true };
  }

  async listSessions(adminId: string) {
    const rows = await this.db
      .select()
      .from(adminSessions)
      .where(eq(adminSessions.adminUserId, adminId))
      .orderBy(desc(adminSessions.createdAt))
      .limit(50);

    return rows.map((row) => ({
      id: row.id,
      created_at: row.createdAt.toISOString(),
      last_seen_at: row.lastSeenAt.toISOString(),
      expires_at: row.expiresAt.toISOString(),
      idle_expires_at: row.idleExpiresAt.toISOString(),
      revoked_at: row.revokedAt ? row.revokedAt.toISOString() : null,
      ip: row.ip,
      user_agent: row.userAgent,
      active: !row.revokedAt && row.expiresAt.getTime() > Date.now() && row.idleExpiresAt.getTime() > Date.now(),
    }));
  }

  async revokeSession(actor: AuthenticatedAdmin, sessionId: string, ip?: string) {
    const [session] = await this.db
      .select()
      .from(adminSessions)
      .where(eq(adminSessions.id, sessionId))
      .limit(1);
    if (!session) {
      throw new ApiException(404, 'HTTP_ERROR', 'Сессия не найдена.');
    }
    if (session.adminUserId !== actor.id && !actor.permissions.includes('admin.manage')) {
      throw new ApiException(403, 'FORBIDDEN', 'Недостаточно прав для отзыва этой сессии.');
    }
    if (!session.revokedAt) {
      await this.db
        .update(adminSessions)
        .set({ revokedAt: new Date() })
        .where(eq(adminSessions.id, sessionId));
    }
    await this.audit.record({
      adminUserId: actor.id,
      action: 'admin.session.revoke',
      resource: 'admin_session',
      resourceId: sessionId,
      payload: { owner_admin_id: session.adminUserId },
      ip,
    });
    return { revoked: true };
  }

  async listLoginLog(limit = 50) {
    const rows = await this.db
      .select()
      .from(adminLoginLog)
      .orderBy(desc(adminLoginLog.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      admin_user_id: row.adminUserId,
      email: row.email,
      success: row.success,
      ip: row.ip,
      user_agent: row.userAgent,
      created_at: row.createdAt.toISOString(),
    }));
  }

  async loadAccess(adminUserId: string): Promise<{ roles: AdminRoleCode[]; permissions: AdminPermission[] }> {
    const roleRows = await this.db
      .select({ code: adminRoles.code })
      .from(adminUserRoles)
      .innerJoin(adminRoles, eq(adminRoles.id, adminUserRoles.roleId))
      .where(eq(adminUserRoles.adminUserId, adminUserId));

    const permissionRows = await this.db
      .select({ code: adminPermissions.code })
      .from(adminUserRoles)
      .innerJoin(adminRolePermissions, eq(adminRolePermissions.roleId, adminUserRoles.roleId))
      .innerJoin(adminPermissions, eq(adminPermissions.id, adminRolePermissions.permissionId))
      .where(eq(adminUserRoles.adminUserId, adminUserId));

    return {
      roles: [...new Set(roleRows.map((row) => row.code))],
      permissions: [...new Set(permissionRows.map((row) => row.code))] as AdminPermission[],
    };
  }

  async createAdmin(input: { email: string; password: string; role: AdminRoleCode }, actorId: string, ip?: string) {
    const email = input.email.trim().toLowerCase();
    const [role] = await this.db.select().from(adminRoles).where(eq(adminRoles.code, input.role)).limit(1);
    if (!role) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Роль администратора не найдена.');
    }
    const passwordHash = await hashPassword(input.password);
    try {
      const [created] = await this.db
        .insert(adminUsers)
        .values({ email, passwordHash })
        .returning();
      await this.db.insert(adminUserRoles).values({ adminUserId: created.id, roleId: role.id });
      await this.audit.record({
        adminUserId: actorId,
        action: 'admin.user.create',
        resource: 'admin_user',
        resourceId: created.id,
        payload: { email, role: input.role },
        ip,
      });
      return this.toAdminDto(created.id);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiException(409, 'DUPLICATE_REQUEST', 'Администратор с такой почтой уже существует.');
      }
      throw error;
    }
  }

  async listAdmins() {
    const rows = await this.db.select().from(adminUsers).orderBy(adminUsers.email);
    return Promise.all(rows.map((row) => this.toAdminDto(row.id)));
  }

  async setDisabled(adminId: string, disabled: boolean, actor: AuthenticatedAdmin, ip?: string) {
    if (adminId === actor.id && disabled) {
      throw new ApiException(409, 'HTTP_ERROR', 'Нельзя отключить собственную учётную запись.');
    }
    const [admin] = await this.db.select().from(adminUsers).where(eq(adminUsers.id, adminId)).limit(1);
    if (!admin) {
      throw new ApiException(404, 'HTTP_ERROR', 'Администратор не найден.');
    }
    await this.db
      .update(adminUsers)
      .set({ disabledAt: disabled ? new Date() : null, updatedAt: new Date() })
      .where(eq(adminUsers.id, adminId));
    if (disabled) {
      await this.db
        .update(adminSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(adminSessions.adminUserId, adminId), isNull(adminSessions.revokedAt)));
    }
    await this.audit.record({
      adminUserId: actor.id,
      action: disabled ? 'admin.user.disable' : 'admin.user.enable',
      resource: 'admin_user',
      resourceId: adminId,
      ip,
    });
    return this.toAdminDto(adminId);
  }

  private async toAdminDto(adminId: string) {
    const [admin] = await this.db.select().from(adminUsers).where(eq(adminUsers.id, adminId)).limit(1);
    if (!admin) {
      throw new ApiException(404, 'HTTP_ERROR', 'Администратор не найден.');
    }
    const access = await this.loadAccess(adminId);
    return {
      id: admin.id,
      email: admin.email,
      totp_enabled: admin.totpEnabled,
      disabled_at: admin.disabledAt ? admin.disabledAt.toISOString() : null,
      roles: access.roles,
      permissions: access.permissions,
      created_at: admin.createdAt.toISOString(),
    };
  }

  private async issueSession(adminId: string, meta: { ip?: string; userAgent?: string }) {
    const token = randomToken();
    const ttlSec = Number(process.env.ADMIN_SESSION_TTL_SEC || 12 * 60 * 60);
    const idleSec = Number(process.env.ADMIN_IDLE_TIMEOUT_SEC || 1800);
    const now = Date.now();
    const [session] = await this.db
      .insert(adminSessions)
      .values({
        adminUserId: adminId,
        tokenHash: hashToken(token),
        expiresAt: new Date(now + ttlSec * 1000),
        idleExpiresAt: new Date(now + idleSec * 1000),
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      })
      .returning();

    const profile = await this.toAdminDto(adminId);
    return {
      status: 'authenticated' as const,
      token,
      expires_at: session.expiresAt.toISOString(),
      idle_expires_at: session.idleExpiresAt.toISOString(),
      session_id: session.id,
      admin: profile,
    };
  }

  private issueChallenge(adminId: string, purpose: ChallengePayload['purpose']): string {
    return signChallenge({
      sub: adminId,
      purpose,
      exp: Date.now() + 10 * 60 * 1000,
    });
  }

  private async logLogin(
    adminUserId: string | null,
    email: string,
    success: boolean,
    meta: { ip?: string; userAgent?: string },
  ) {
    await this.db.insert(adminLoginLog).values({
      adminUserId,
      email,
      success,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
  }

  private async assertNotRateLimited(email: string, ip?: string) {
    const since = new Date(Date.now() - LOGIN_WINDOW_MS);
    const [row] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(adminLoginLog)
      .where(
        and(
          eq(adminLoginLog.success, false),
          gte(adminLoginLog.createdAt, since),
          or(eq(adminLoginLog.email, email), ip ? eq(adminLoginLog.ip, ip) : sql`false`),
        ),
      );
    if (Number(row?.count ?? 0) >= LOGIN_MAX_FAILURES) {
      throw new ApiException(429, 'RATE_LIMITED', 'Слишком много неудачных попыток входа. Повторите позже.');
    }
  }

  private assertSecrets() {
    if (!process.env.ADMIN_TOTP_KEY?.trim()) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Ключ двухфакторной проверки не задан на сервере.');
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current && typeof current === 'object') {
    if ('code' in current && (current as { code?: string }).code === '23505') {
      return true;
    }
    current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
  }
  return false;
}
