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
  embeddedNat64Ipv4,
  isPrivateAddress,
} from '../../integrations/outbound/outbound-url.guard';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';
import { hasPermission } from '../roles/role-store';
import { AiConfig, MAX_INPUT_CHARS, RawAiEnv, applyLevel, baseConfig, isTrue } from './ai-config';
import { buildMessages } from './ai-prompts';
import { AiProviderError, streamChat } from './ai-provider';
import { AiGenerateDto, AiServiceType, UpdateAiConnectionDto, UpdateAiSettingsDto } from './ai.dto';
import { SystemSettingsStore } from '../system-settings/system-settings.store';
import { WindowLimiter } from '../common/window-limiter';
import { sameEndpoint } from '../common/endpoint';

export function cleanNotice(text?: string | null): string {
  return (text ?? '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim()
    .slice(0, 500);
}

export interface SavedAiSettings {
  serviceType: AiServiceType;
  url: string;
  model: string;
  chatModel: string;
  allowExternal: boolean;
}

export const AI_TEST_RATE = 5;

@Injectable()
export class AiService {
  private readonly testLimiter = new WindowLimiter(AI_TEST_RATE, 60_000);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly config: ConfigService,
    private readonly urlGuard: OutboundUrlGuard,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
    private readonly store: SystemSettingsStore,
  ) {}

  private managedByServer(): boolean {
    return !!this.config.get<string>('AI_DRIVER')?.trim();
  }

  // Read on every use, so that changes apply to all instances at once.
  private async rawEnv(workspaceId: string): Promise<RawAiEnv> {
    const get = (k: string) => this.config.get<string>(k);
    const limits = {
      maxOutputTokens: get('AI_MAX_OUTPUT_TOKENS'),
      timeoutSeconds: get('AI_REQUEST_TIMEOUT_SECONDS'),
      disableThinking: get('AI_DISABLE_THINKING'),
    };
    if (this.managedByServer()) {
      return {
        driver: get('AI_DRIVER'),
        model: get('AI_COMPLETION_MODEL'),
        chatModel: get('AI_CHAT_MODEL'),
        openAiUrl: get('OPENAI_API_URL'),
        openAiKey: get('OPENAI_API_KEY'),
        ollamaUrl: get('OLLAMA_API_URL'),
        allowExternal: get('AI_ALLOW_EXTERNAL'),
        ...limits,
      };
    }
    const saved = await this.store.get<SavedAiSettings>(workspaceId, 'ai');
    if (!saved) return limits;
    const v = saved.value;
    return {
      driver: v.serviceType,
      model: v.model,
      chatModel: v.chatModel,
      openAiUrl: v.url,
      openAiKey: saved.secret ?? undefined,
      ollamaUrl: v.url,
      allowExternal: String(v.allowExternal === true),
      ...limits,
    };
  }

  async resolveConfig(workspaceId: string): Promise<{ cfg: AiConfig; pinned?: PinnedAddress }> {
    const env = await this.rawEnv(workspaceId);
    const cfg = baseConfig(env);
    if (!cfg.available) return { cfg };
    try {
      const pinned = await this.urlGuard.validate(cfg.baseUrl!);
      const isPrivate = isPrivateAddress(embeddedNat64Ipv4(pinned.address) ?? pinned.address);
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
    const { cfg } = await this.resolveConfig(workspace.id);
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
    const { cfg } = await this.resolveConfig(workspace.id);
    const settings = await this.readSettings(workspace.id);
    const connection = await this.connectionView(workspace.id);
    return {
      managedByServer: this.managedByServer(),
      connection,
      enabled: settings.enabled,
      chat: settings.chat,
      notice: settings.notice,
      available: cfg.available,
      reason: cfg.reason ?? null,
      level: cfg.level,
      driver: cfg.driver ?? null,
      model: cfg.model ?? null,
      host: cfg.host ?? null,
      hasKey: connection.hasApiKey,
      maxInputChars: MAX_INPUT_CHARS,
      maxOutputTokens: cfg.maxOutputTokens,
      ratePerMinute: 20,
    };
  }

  async prepareChat(user: User, workspace: Workspace) {
    if (!hasPermission(user, 'ai')) throw new ForbiddenException();
    const settings = await this.readSettings(workspace.id);
    if (!settings.chat) throw new ForbiddenException('The AI chat is turned off');
    const { cfg, pinned } = await this.resolveConfig(workspace.id);
    if (!cfg.available || !pinned) throw new ServiceUnavailableException('The AI service is not set up');
    return { cfg: { ...cfg, model: cfg.chatModel ?? cfg.model }, pinned };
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

  private async connectionView(workspaceId: string) {
    if (this.managedByServer()) {
      const env = await this.rawEnv(workspaceId);
      const ollama = env.driver === 'ollama';
      return {
        serviceType: (ollama ? 'ollama' : 'openai-compatible') as AiServiceType,
        url: (ollama ? env.ollamaUrl : env.openAiUrl) ?? '',
        model: env.model ?? '',
        chatModel: env.chatModel ?? '',
        allowExternal: isTrue(env.allowExternal),
        hasApiKey: !!env.openAiKey,
      };
    }
    const saved = await this.store.get<SavedAiSettings>(workspaceId, 'ai');
    return {
      serviceType: saved?.value.serviceType ?? ('ollama' as AiServiceType),
      url: saved?.value.url ?? '',
      model: saved?.value.model ?? '',
      chatModel: saved?.value.chatModel ?? '',
      allowExternal: saved?.value.allowExternal === true,
      hasApiKey: !!saved?.secret,
    };
  }

  private assertEditable() {
    if (this.managedByServer()) {
      throw new BadRequestException('The AI service is set by the server configuration (.env)');
    }
  }

  private auditConnection(workspaceId: string, fields: string[], allowExternal: boolean) {
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.AI_SETTINGS_UPDATED),
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspaceId,
      metadata: { fields, allowExternal },
    });
  }

  async saveConnection(user: User, workspace: Workspace, dto: UpdateAiConnectionDto) {
    this.assertAdmin(user);
    this.assertEditable();
    const before = await this.store.get<SavedAiSettings>(workspace.id, 'ai');
    const next: SavedAiSettings = {
      serviceType: dto.serviceType,
      url: dto.url.replace(/\/+$/, ''),
      model: dto.model,
      chatModel: dto.chatModel ?? '',
      allowExternal: dto.allowExternal,
    };
    let apiKey: string | null | undefined = undefined;
    if (dto.apiKey?.trim()) apiKey = dto.apiKey.trim();
    else if (dto.removeApiKey) apiKey = null;
    else if (before?.secret && !sameEndpoint(next.url, before.value.url)) {
      // The stored key must never be sent to a different server.
      throw new BadRequestException('The server address was changed. Enter the access key again.');
    }
    await this.store.save(workspace.id, 'ai', next, apiKey, user.id);

    const changed = (Object.keys(next) as (keyof SavedAiSettings)[]).filter((k) => next[k] !== before?.value[k]);
    this.auditConnection(
      workspace.id,
      [...changed, ...(apiKey || (apiKey === null && before?.secret) ? ['apiKey'] : [])],
      next.allowExternal,
    );
    return this.adminSettings(user, workspace);
  }

  async removeConnection(user: User, workspace: Workspace) {
    this.assertAdmin(user);
    this.assertEditable();
    await this.store.remove(workspace.id, 'ai');
    this.auditConnection(workspace.id, ['removed'], false);
    return this.adminSettings(user, workspace);
  }

  async testConnection(user: User, workspace: Workspace): Promise<{ ok: boolean; reason?: string; message?: string }> {
    this.assertAdmin(user);
    if (!this.testLimiter.take(user.id)) {
      throw new ForbiddenException('Too many tests, try again in a minute');
    }
    const { cfg, pinned } = await this.resolveConfig(workspace.id);
    let result: { ok: boolean; reason?: string; message?: string };
    if (!cfg.available || !pinned) {
      result = { ok: false, reason: cfg.reason ?? 'not-configured' };
    } else {
      result = { ok: true };
      for (const model of new Set([cfg.model!, cfg.chatModel ?? cfg.model!])) {
        const abort = new AbortController();
        try {
          const stream = streamChat({
            baseUrl: cfg.baseUrl!,
            pinned,
            apiKey: cfg.apiKey,
            model,
            messages: [{ role: 'user', content: 'Reply with OK.' }],
            maxOutputTokens: cfg.maxOutputTokens,
            timeoutMs: Math.min(cfg.timeoutMs, 60_000),
            disableThinking: cfg.disableThinking,
            signal: abort.signal,
          });
          for await (const _ of stream) {
            abort.abort();
            break;
          }
        } catch (err) {
          result = {
            ok: false,
            reason: err instanceof AiProviderError ? err.code : 'unknown',
            message: err instanceof AiProviderError ? err.message : 'The AI request failed.',
          };
          break;
        }
      }
    }
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.AI_TESTED),
      resourceType: AuditResource.WORKSPACE,
      resourceId: workspace.id,
      metadata: { ok: result.ok, ...(result.reason ? { reason: result.reason } : {}) },
    });
    return result;
  }

  async updateSettings(user: User, workspace: Workspace, dto: UpdateAiSettingsDto) {
    this.assertAdmin(user);
    const before = await this.readSettings(workspace.id);
    const changes: Record<string, unknown> = {};
    if (dto.enabled !== undefined) {
      if (dto.enabled) {
        const { cfg } = await this.resolveConfig(workspace.id);
        if (!cfg.available) {
          throw new BadRequestException('The AI service is not set up');
        }
      }
      changes.generative = dto.enabled;
    }
    if (dto.chat !== undefined) {
      if (dto.chat) {
        const { cfg } = await this.resolveConfig(workspace.id);
        if (!cfg.available) {
          throw new BadRequestException('The AI service is not set up');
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

    const { cfg, pinned } = await this.resolveConfig(workspace.id);
    if (!cfg.available || !pinned) throw new ServiceUnavailableException('The AI service is not set up');

    // Only kind, length and level are logged, never the text.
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
