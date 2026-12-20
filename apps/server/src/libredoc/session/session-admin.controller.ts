// LibreDoc (AGPL-3.0).
import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { IsUUID } from 'class-validator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { SessionAdminService } from './session-admin.service';

class RevokeUserSessionsDto {
  @IsUUID()
  userId: string;
}

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@Controller('session-admin')
export class SessionAdminController {
  constructor(private readonly service: SessionAdminService) {}

  @HttpCode(HttpStatus.OK)
  @Post('revoke-user')
  revokeUser(
    @Body() dto: RevokeUserSessionsDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.revokeAllOf(user, workspace, dto.userId);
  }
}
