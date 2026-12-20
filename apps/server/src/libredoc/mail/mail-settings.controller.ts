// LibreDoc (AGPL-3.0).
import { Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { MailSettingsService } from './mail-settings.service';

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@Controller('mail-settings')
export class MailSettingsController {
  constructor(private readonly service: MailSettingsService) {}

  @HttpCode(HttpStatus.OK)
  @Post('available')
  available() {
    return this.service.available();
  }

  @HttpCode(HttpStatus.OK)
  @Post('status')
  status(@AuthUser() user: User) {
    return this.service.status(user);
  }

  @HttpCode(HttpStatus.OK)
  @Post('test')
  test(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.service.sendTest(user, workspace);
  }
}
