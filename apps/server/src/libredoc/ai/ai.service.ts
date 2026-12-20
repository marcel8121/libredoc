// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuditResource } from '../../common/events/audit-events';
import { AUDIT_SERVICE, IAuditService } from '../../integrations/audit/audit.service';
import {
  OutboundUrlError,
  OutboundUrlGuard,
  PinnedAddress,
  isPrivateAddress,
} from '../../integrations/outbound/outbound-url.guard';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';
import { hasPermission } from '../roles/role-store';
import { AiConfig, MAX_INPUT_CHARS, RawAiEnv, applyLevel, baseConfig, isTrue } from './ai-config';
import { buildMessages } from './ai-prompts';
import { AiProviderError, streamChat } from './ai-provider';
import { AiGenerateDto, UpdateAiSettingsDto } from './ai.dto';

export function cleanNotice(text?: string | null): string {
  return (text ?? '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim()
    .slice(0, 500);
}

@Injectable()
export class AiService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly config: ConfigService,
    private readonly urlGuard: OutboundUrlGuard,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  private rawEnv(): RawAiEnv {
    const get = (k: string) => this.config.get<string>(k);
    return {
      driver: get('AI_DRIVER'),
      model: get('AI_COMPLETION_MODEL'),
      openAiUrl: get('OPENAI_API_URL'),
      openAiKey: get('OPENAI_API_KEY'),
      ollamaUrl: get('OLLAMA_API_URL'),
      allowExternal: get('AI_ALLOW_EXTERNAL'),
      maxOutputTokens: get('AI_MAX_OUTPUT_TOKENS'),
      timeoutSeconds: get('AI_REQUEST_TIMEOUT_SECONDS'),
      disableThinking: get('AI_DISABLE_THINKING'),
    };
  }

  async resolveConfig(): Promise<{ cfg: AiConfig; pinned?: PinnedAddress }> {
    const env = this.rawEnv();
    const cfg = baseConfig(env);
    if (!cfg.available) return { cfg };
    try {
      const pinned = await this.urlGuard.validate(cfg.baseUrl!);
      const isPrivate = isPrivateAddress(pinned.address);
      const leveled = applyLevel(cfg, isPrivate, isTrue(env.allowExternal));
      return { cfg: leveled, pinned: leveled.available ? pinned : undefined };
    } catch (err) {
      if (err instanceof OutboundUrlError) {
        return { cfg: { ...cfg, available: false, reason: 'private-network-not-allowed', level: 'none' } };
      }
      throw err;
    }
  }

  private async readSettings(workspaceId: string) {
    const row = await this.db
      .selectFrom('workspaces')
      .select(sql<any>`settings->'ai'`.as('ai'))
      .where('id', '=', workspaceId)
      .executeTakeFirst();
    const ai = (row?.ai ?? {}) as Record<string, unknown>;
    return {
      enabled: ai.generative === true,
      chat: ai.chat === true,
      notice: typeof ai.notice === 'string' ? ai.notice : '',
    };
  }

  async status(user: User, workspace: Workspace) {
    const { cfg } = await this.resolveConfig();
    const settings = await this.readSettings(workspace.id);
    const allowed = hasPermission(user, 'ai');
    return {
      enabled: settings.enabled,
      available: cfg.available,
      level: cfg.available ? cfg.level : 'none',
      allowed,
      ready: settings.enabled && cfg.available && allowed,
      chatEnabled: settings.chat,
      chatReady: settings.chat && cfg.available && allowed,
      notice: settings.notice,
      maxInputChars: MAX_INPUT_CHARS,
    };
  }

  async adminSettings(user: User, workspace: Workspace) {
    this.assertAdmin(user);
    const { cfg } = await this.resolveConfig();
    const settings = await this.readSettings(workspace.id);
    return {
      enabled: settings.enabled,
      chat: settings.chat,
      notice: settings.notice,
      available: cfg.available,
      reason: cfg.reason ?? null,
      level: cfg.level,
      driver: cfg.driver ?? null,
      model: cfg.model ?? null,
      host: cfg.host ?? null,
      hasKey: !!this.config.get<string>('OPENAI_API_KEY'),
      maxInputChars: MAX_INPUT_CHARS,
      maxOutputTokens: cfg.maxOutputTokens,
      ratePerMinute: 20,
    };
  }

  async prepareChat(user: User, workspace: Workspace) {
    if (!hasPermission(user, 'ai')) throw new ForbiddenException();
    const settings = await this.readSettings(workspace.id);
    if (!settings.chat) throw new ForbiddenException('The AI chat is turned off');
    const { cfg, pinned } = await this.resolveConfig();
    if (!cfg.available || !pinned) throw new ServiceUnavailableException('The AI service is not set up');
    return { cfg, pinned };
  }

  async assertChatAccess(user: User, workspace: Workspace) {
    if (!hasPermission(user, 'ai')) throw new ForbiddenException();
    const settings = await this.readSettings(workspace.id);
    if (!settings.chat) throw new ForbiddenException('The AI chat is turned off');
  }

  logUsed(workspaceId: string, metadata: Record<string, unknown>) {
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.AI_USED),
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspaceId,
      metadata,
    });
  }

  private assertAdmin(user: User) {
    if (!hasPermission(user, 'settings')) throw new ForbiddenException();
  }

  async updateSettings(user: User, workspace: Workspace, dto: UpdateAiSettingsDto) {
    this.assertAdmin(user);
    const before = await this.readSettings(workspace.id);
    const changes: Record<string, unknown> = {};
    if (dto.enabled !== undefined) {
      if (dto.enabled) {
        const { cfg } = await this.resolveConfig();
        if (!cfg.available) {
          throw new BadRequestException('The AI service is not set up on the server');
        }
      }
      changes.generative = dto.enabled;
    }
    if (dto.chat !== undefined) {
      if (dto.chat) {
        const { cfg } = await this.resolveConfig();
        if (!cfg.available) {
          throw new BadRequestException('The AI service is not set up on the server');
        }
      }
      changes.chat = dto.chat;
    }
    if (dto.notice !== undefined) changes.notice = cleanNotice(dto.notice);
    if (Object.keys(changes).length) {
      await this.db
        .updateTable('workspaces')
        .set({
          settings: sql`COALESCE(settings, '{}'::jsonb)
            || jsonb_build_object('ai', COALESCE(settings->'ai', '{}'::jsonb) || ${JSON.stringify(changes)}::text::jsonb)`,
          updatedAt: new Date(),
        })
        .where('id', '=', workspace.id)
        .execute();
      this.auditService.log({
        event: asAuditEvent(LibredocAuditEvent.AI_SETTINGS_UPDATED),
        resourceType: AuditResource.WORKSPACE,
        resourceId: workspace.id,
        changes: {
          before: { enabled: before.enabled, chat: before.chat, noticeSet: !!before.notice },
          after: {
            enabled: dto.enabled ?? before.enabled,
            chat: dto.chat ?? before.chat,
            noticeSet: dto.notice !== undefined ? !!changes.notice : !!before.notice,
          },
        },
      });
    }
    return this.adminSettings(user, workspace);
  }

  async prepareGenerate(user: User, workspace: Workspace, dto: AiGenerateDto) {
    if (!hasPermission(user, 'ai')) throw new ForbiddenException();
    const settings = await this.readSettings(workspace.id);
    if (!settings.enabled) throw new ForbiddenException('The AI assistant is turned off');

    const text = dto.text ?? '';
    const prompt = (dto.prompt ?? '').trim();
    if (['improve', 'fixGrammar', 'shorter', 'longer', 'simplify', 'summarize', 'translate', 'custom', 'continue'].includes(dto.action) && !text.trim()) {
      throw new BadRequestException('There is no text to work on');
    }
    if (['custom', 'write'].includes(dto.action) && !prompt) {
      throw new BadRequestException('The instruction is empty');
    }

    const { cfg, pinned } = await this.resolveConfig();
    if (!cfg.available || !pinned) throw new ServiceUnavailableException('The AI service is not set up');

    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.AI_USED),
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspace.id,
      metadata: { action: dto.action, inputChars: text.length, level: cfg.level },
    });

    const messages = buildMessages({ action: dto.action, text, prompt, language: dto.language });
    return (signal: AbortSignal) =>
      streamChat({
        baseUrl: cfg.baseUrl!,
        pinned,
        apiKey: cfg.apiKey,
        model: cfg.model!,
        messages,
        maxOutputTokens: cfg.maxOutputTokens,
        timeoutMs: cfg.timeoutMs,
        disableThinking: cfg.disableThinking,
        signal,
      });
  }
}

export { AiProviderError };
