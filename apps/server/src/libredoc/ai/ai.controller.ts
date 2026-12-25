import { Body, Controller, HttpCode, HttpStatus, Logger, Post, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { FastifyReply, FastifyRequest } from 'fastify';
import { Readable } from 'node:stream';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ALL_NAMED_THROTTLERS_SKIPPED, AI_CHAT_THROTTLER } from '../../integrations/throttle/throttler-names';
import { UserThrottlerGuard } from '../../integrations/throttle/user-throttler.guard';
import { AiGenerateDto, UpdateAiConnectionDto, UpdateAiSettingsDto } from './ai.dto';
import { AiProviderError, AiService } from './ai.service';

export const AI_STREAM_ERROR = '\u0000LIBREDOC_AI_ERROR:';

@SkipThrottle({ ...ALL_NAMED_THROTTLERS_SKIPPED, [AI_CHAT_THROTTLER]: false })
@UseGuards(JwtAuthGuard, UserThrottlerGuard)
@RequireSessionAuth()
@Controller('ai')
export class AiController {
  private readonly logger = new Logger(AiController.name);

  constructor(private readonly ai: AiService) {}

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('status')
  status(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.ai.status(user, workspace);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('settings')
  settings(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.ai.adminSettings(user, workspace);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('settings/update')
  update(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: UpdateAiSettingsDto) {
    return this.ai.updateSettings(user, workspace, dto);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('settings/connection')
  saveConnection(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: UpdateAiConnectionDto) {
    return this.ai.saveConnection(user, workspace, dto);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('settings/connection/remove')
  removeConnection(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.ai.removeConnection(user, workspace);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('settings/test')
  test(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace) {
    return this.ai.testConnection(user, workspace);
  }

  @Throttle({ [AI_CHAT_THROTTLER]: { limit: 20, ttl: 60_000 } })
  @Post('generate')
  async generate(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: AiGenerateDto,
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
  ) {
    const start = await this.ai.prepareGenerate(user, workspace, dto);
    const abort = new AbortController();
    res.raw.on('close', () => abort.abort());
    const logger = this.logger;

    async function* body() {
      try {
        for await (const chunk of start(abort.signal)) yield chunk;
      } catch (err: any) {
        if (abort.signal.aborted) return;
        const code = err instanceof AiProviderError ? err.code : 'unknown';
        logger.warn(`AI request failed: ${code}`);
        yield `${AI_STREAM_ERROR}${err instanceof AiProviderError ? err.message : 'The AI request failed.'}`;
      }
    }

    res
      .status(200)
      .header('Content-Type', 'text/plain; charset=utf-8')
      .header('Cache-Control', 'no-store, no-transform')
      .header('X-Accel-Buffering', 'no');
    return res.send(Readable.from(body()));
  }
}
