// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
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
import { LOGIN_WINDOW_MS, loginIpLimit } from '../login-guard/login-limits';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { SsoProviderService } from './sso-provider.service';
import { SsoAuthService } from './sso-auth.service';
import {
  CreateSsoProviderDto,
  SsoProviderIdDto,
  UpdateSsoProviderDto,
} from './sso.dto';

const SSO_THROTTLE = {
  [AUTH_THROTTLER]: { limit: () => loginIpLimit(), ttl: LOGIN_WINDOW_MS },
};

@SkipThrottle({ ...ALL_NAMED_THROTTLERS_SKIPPED, [AUTH_THROTTLER]: false })
@UseGuards(ThrottlerGuard)
@Controller('sso')
export class SsoController {
  constructor(
    private readonly providers: SsoProviderService,
    private readonly ssoAuth: SsoAuthService,
  ) {}

  @Throttle(SSO_THROTTLE)
  @Get(':id/login')
  async login(
    @AuthWorkspace() workspace: Workspace,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('mode') mode: string,
    @Query('redirect') redirect: string,
    @Res() res: FastifyReply,
  ) {
    try {
      const url = await this.ssoAuth.start(
        workspace,
        id,
        { mode: mode === 'link' ? 'link' : 'login', redirect },
        res,
      );
      return res.redirect(url, 302);
    } catch {
      return res.redirect(
        `/login?ssoError=${encodeURIComponent('Sign-in with this provider failed.')}`,
        302,
      );
    }
  }

  @Throttle(SSO_THROTTLE)
  @Get(':id/callback')
  async callback(
    @AuthWorkspace() workspace: Workspace,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
  ) {
    const target = await this.ssoAuth.callback(workspace, id, req, res);
    return res.redirect(target, 302);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('accounts')
  accounts(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.ssoAuth.listLinkedAccounts(user, workspace);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('accounts/unlink')
  unlink(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: SsoProviderIdDto,
  ) {
    return this.ssoAuth.unlink(user, workspace, dto.id);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('providers')
  list(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.providers.list(user, workspace);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('providers/create')
  create(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: CreateSsoProviderDto,
  ) {
    return this.providers.create(user, workspace, dto);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('providers/update')
  update(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: UpdateSsoProviderDto,
  ) {
    return this.providers.update(user, workspace, dto);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @UseGuards(JwtAuthGuard)
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('providers/delete')
  remove(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: SsoProviderIdDto,
  ) {
    return this.providers.remove(user, workspace, dto.id);
  }
}
