// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { FastifyReply, FastifyRequest } from 'fastify';
import {
  ALL_NAMED_THROTTLERS_SKIPPED,
  AUTH_THROTTLER,
} from '../../integrations/throttle/throttler-names';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { MfaService } from './mfa.service';
import { LOGIN_WINDOW_MS, loginIpLimit } from '../login-guard/login-limits';

const LOGIN_STEP_THROTTLE = {
  [AUTH_THROTTLER]: { limit: () => loginIpLimit(), ttl: LOGIN_WINDOW_MS },
};
import { MfaCodeDto, MfaResetUserDto } from './mfa.dto';

@SkipThrottle({ ...ALL_NAMED_THROTTLERS_SKIPPED, [AUTH_THROTTLER]: false })
@UseGuards(ThrottlerGuard)
@Controller('mfa')
export class MfaController {
  constructor(private readonly mfaService: MfaService) {}

  @Throttle(LOGIN_STEP_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('login/info')
  loginInfo(
    @Req() req: FastifyRequest,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.mfaService.getLoginInfo(req, workspace);
  }

  @Throttle(LOGIN_STEP_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('login/verify')
  async loginVerify(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: MfaCodeDto,
  ) {
    await this.mfaService.loginVerify(req, res, workspace, dto.code);
  }

  @Throttle(LOGIN_STEP_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('login/setup')
  loginSetup(
    @Req() req: FastifyRequest,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.mfaService.loginSetup(req, workspace);
  }

  @Throttle(LOGIN_STEP_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('login/enable')
  loginEnable(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: MfaCodeDto,
  ) {
    return this.mfaService.loginEnable(req, res, workspace, dto.code);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('status')
  status(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.mfaService.getStatus(user, workspace);
  }

  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('setup')
  setup(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.mfaService.setup(user, workspace);
  }

  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('enable')
  async enable(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: MfaCodeDto,
  ) {
    const backupCodes = await this.mfaService.enable(user, workspace, dto.code);
    return { backupCodes };
  }

  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('disable')
  disable(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: MfaCodeDto,
  ) {
    return this.mfaService.disable(user, workspace, dto.code);
  }

  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('backup-codes')
  backupCodes(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: MfaCodeDto,
  ) {
    return this.mfaService.regenerateBackupCodes(user, workspace, dto.code);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('members')
  members(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.mfaService.listEnabledUserIds(user, workspace);
  }

  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('reset-user')
  resetUser(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: MfaResetUserDto,
  ) {
    return this.mfaService.resetForUser(user, workspace, dto.userId);
  }
}
