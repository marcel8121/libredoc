// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsInt, Max, Min } from 'class-validator';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { Public } from '../../common/decorators/public.decorator';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../integrations/audit/audit.service';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import WorkspaceAbilityFactory from '../../core/casl/abilities/workspace-ability.factory';
import {
  WorkspaceCaslAction,
  WorkspaceCaslSubject,
} from '../../core/casl/interfaces/workspace-ability.type';
import {
  getPasswordPolicy,
  MAX_ALLOWED_LENGTH,
  MIN_ALLOWED_LENGTH,
  normalizePolicy,
} from './password-policy';

export class PasswordPolicyDto {
  @IsInt()
  @Min(MIN_ALLOWED_LENGTH)
  @Max(MAX_ALLOWED_LENGTH)
  minLength: number;

  @IsBoolean()
  requireNumber: boolean;

  @IsBoolean()
  requireMixedCase: boolean;

  @IsBoolean()
  requireSymbol: boolean;
}

@Controller('security-settings')
export class SecuritySettingsController {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly workspaceAbility: WorkspaceAbilityFactory,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('password-policy')
  async publicPolicy(@Req() req: any) {
    const workspaceId = req.raw?.workspaceId;
    if (!workspaceId) return normalizePolicy(null);
    return getPasswordPolicy(this.db, workspaceId);
  }

  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('password-policy/update')
  async update(
    @Body() dto: PasswordPolicyDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    const ability = this.workspaceAbility.createForUser(user, workspace);
    if (
      ability.cannot(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Settings)
    ) {
      throw new ForbiddenException();
    }

    const before = await getPasswordPolicy(this.db, workspace.id);
    const policy = normalizePolicy(dto);
    await this.db
      .updateTable('workspaces')
      .set({
        settings: sql`jsonb_set(coalesce(settings, '{}'::jsonb), '{security}', coalesce(settings->'security', '{}'::jsonb) || jsonb_build_object('passwordPolicy', ${JSON.stringify(policy)}::text::jsonb))`,
      })
      .where('id', '=', workspace.id)
      .execute();

    this.auditService.log({
      event: AuditEvent.WORKSPACE_UPDATED,
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspace.id,
      changes: {
        before: { passwordPolicy: before },
        after: { passwordPolicy: policy },
      },
    });
    return policy;
  }
}
