import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { MailSettingsService } from './mail-settings.service';
import { UpdateMailSettingsDto } from './mail.dto';

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@Controller('mail-settings')
export class MailSettingsController {
  constructor(private readonly service: MailSettingsService) {}

  /** For every signed-in person: yes or no only. */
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
  @Post('update')
  update(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: UpdateMailSettingsDto) {
    return this.service.update(user, workspace, dto);
  }

  @HttpCode(HttpStatus.OK)
  @Post('remove')
  remove(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.service.remove(user, workspace);
  }

  @HttpCode(HttpStatus.OK)
  @Post('test')
  test(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.service.sendTest(user, workspace);
  }
}
