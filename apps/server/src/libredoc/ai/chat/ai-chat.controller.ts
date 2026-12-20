// LibreDoc (AGPL-3.0).
import { Body, Controller, HttpCode, HttpStatus, Logger, Post, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { FastifyReply } from 'fastify';
import { Readable } from 'node:stream';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { ALL_NAMED_THROTTLERS_SKIPPED, AI_CHAT_THROTTLER } from '../../../integrations/throttle/throttler-names';
import { UserThrottlerGuard } from '../../../integrations/throttle/user-throttler.guard';
import { AiProviderError } from '../ai-provider';
import { AiChatService } from './ai-chat.service';
import { ChatIdDto, ListChatsDto, SendChatDto, UpdateChatDto } from './ai-chat.dto';

@SkipThrottle({ ...ALL_NAMED_THROTTLERS_SKIPPED, [AI_CHAT_THROTTLER]: false })
@UseGuards(JwtAuthGuard, UserThrottlerGuard)
@RequireSessionAuth()
@Controller('ai/chats')
export class AiChatController {
  private readonly logger = new Logger(AiChatController.name);

  constructor(private readonly chats: AiChatService) {}

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post()
  list(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: ListChatsDto) {
    return this.chats.list(user, workspace, dto.limit);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('info')
  info(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: ChatIdDto) {
    return this.chats.info(user, workspace, dto.chatId);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('update')
  update(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: UpdateChatDto) {
    return this.chats.rename(user, workspace, dto.chatId, dto.title);
  }

  @SkipThrottle({ [AI_CHAT_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('delete')
  remove(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: ChatIdDto) {
    return this.chats.remove(user, workspace, dto.chatId);
  }

  @Throttle({ [AI_CHAT_THROTTLER]: { limit: 20, ttl: 60_000 } })
  @Post('send')
  async send(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: SendChatDto,
    @Res() res: FastifyReply,
  ) {
    const start = await this.chats.prepareSend(user, workspace, dto);
    const abort = new AbortController();
    res.raw.on('close', () => abort.abort());
    const logger = this.logger;
    const line = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`;

    async function* body() {
      try {
        for await (const event of start(abort.signal)) yield line(event);
        yield 'data: [DONE]\n\n';
      } catch (err: any) {
        if (abort.signal.aborted) return;
        const code = err instanceof AiProviderError ? err.code : 'unknown';
        logger.warn(`AI chat request failed: ${code}`);
        yield line({ type: 'error', message: err instanceof AiProviderError ? err.message : 'The AI request failed.', code });
        yield 'data: [DONE]\n\n';
      }
    }

    res
      .status(200)
      .header('Content-Type', 'text/event-stream; charset=utf-8')
      .header('Cache-Control', 'no-store, no-transform')
      .header('X-Accel-Buffering', 'no');
    return res.send(Readable.from(body()));
  }
}
