// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsUUID } from 'class-validator';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { User } from '@docmost/db/types/entity.types';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditResource } from '../../common/events/audit-events';
import { canActOnUser, hasPermission } from '../roles/role-store';
import {
  asAuditEvent,
  asAuditResource,
  LibredocAuditEvent,
} from '../audit/libredoc-audit-events';
import { LoginGuardService } from './login-guard.service';

export class UnlockDto {
  @IsUUID()
  userId: string;
}

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@Controller('login-guard')
export class LoginGuardController {
  constructor(
    private readonly loginGuard: LoginGuardService,
    @InjectKysely() private readonly db: KyselyDB,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  private assertAllowed(user: User) {
    if (!hasPermission(user, 'members')) throw new ForbiddenException();
  }

  @HttpCode(HttpStatus.OK)
  @Post('status')
  async status(@AuthUser() user: User) {
    this.assertAllowed(user);
    const all = await this.loginGuard.listLocked(user.workspaceId);
    const accounts = all.filter(
      (a) =>
        a.userId === user.id ||
        canActOnUser(user, {
          id: a.userId,
          role: a.role,
          workspaceId: user.workspaceId,
        }),
    );
    return { limits: this.loginGuard.limits(), accounts };
  }

  @HttpCode(HttpStatus.OK)
  @Post('unlock')
  async unlock(@AuthUser() user: User, @Body() dto: UnlockDto) {
    this.assertAllowed(user);
    const target = await this.db
      .selectFrom('users')
      .select(['id', 'role', 'workspaceId'])
      .where('id', '=', dto.userId)
      .where('workspaceId', '=', user.workspaceId)
      .executeTakeFirst();
    if (!target) throw new NotFoundException('User not found');
    if (target.id !== user.id && !canActOnUser(user, target)) {
      throw new ForbiddenException(
        'You cannot unlock a user with a role equal to or above your own',
      );
    }
    await this.loginGuard.unlock(user.workspaceId, target.id);
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.USER_UNLOCKED),
      resourceType: asAuditResource(AuditResource.USER),
      resourceId: target.id,
    });
    return { ok: true };
  }
}
