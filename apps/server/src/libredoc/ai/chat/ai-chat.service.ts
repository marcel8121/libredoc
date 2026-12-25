// LibreDoc (AGPL-3.0).
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { Page, User, Workspace } from '@docmost/db/types/entity.types';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import { SpaceMemberRepo } from '@docmost/db/repos/space/space-member.repo';
import SpaceAbilityFactory from '../../../core/casl/abilities/space-ability.factory';
import { SpaceCaslAction, SpaceCaslSubject } from '../../../core/casl/interfaces/space-ability.type';
import { AiService } from '../ai.service';
import { streamChat } from '../ai-provider';
import {
  CHAT_CONTEXT_CHARS,
  CHAT_MAX_MESSAGES_PER_CHAT,
  CHAT_MAX_PAGES,
  ChatSource,
  ContextPage,
  HistoryMessage,
  buildChatMessages,
  buildPagesBlock,
  buildTsQuery,
  chatTitle,
  cleanExcerpt,
  extractKeywords,
  toSource,
} from './ai-chat-context';
import { SendChatDto } from './ai-chat.dto';

export type ChatEvent =
  | { type: 'chat_created'; chatId: string }
  | { type: 'sources'; sources: ChatSource[] }
  | { type: 'content'; text: string }
  | { type: 'done'; messageId: string };

const CONTEXT_PAGE_CHARS = 6_000;
const INTRO_CHARS = 400;

@Injectable()
export class AiChatService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly ai: AiService,
    private readonly pageRepo: PageRepo,
    private readonly pagePermissionRepo: PagePermissionRepo,
    private readonly spaceMemberRepo: SpaceMemberRepo,
    private readonly spaceAbility: SpaceAbilityFactory,
  ) {}

  private async ownChat(user: User, workspaceId: string, chatId: string) {
    const chat = await this.db
      .selectFrom('aiChats')
      .selectAll()
      .where('id', '=', chatId)
      .where('workspaceId', '=', workspaceId)
      .where('creatorId', '=', user.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!chat) throw new NotFoundException('Chat not found');
    return chat;
  }

  async list(user: User, workspace: Workspace, limit = 100) {
    const items = await this.db
      .selectFrom('aiChats')
      .select(['id', 'workspaceId', 'creatorId', 'title', 'createdAt', 'updatedAt'])
      .where('workspaceId', '=', workspace.id)
      .where('creatorId', '=', user.id)
      .where('deletedAt', 'is', null)
      .orderBy('updatedAt', 'desc')
      .limit(limit)
      .execute();
    return { items };
  }

  async info(user: User, workspace: Workspace, chatId: string) {
    const chat = await this.ownChat(user, workspace.id, chatId);
    const messages = await this.db
      .selectFrom('aiChatMessages')
      .select(['id', 'chatId', 'role', 'content', 'toolCalls', 'metadata', 'createdAt'])
      .where('chatId', '=', chat.id)
      .where('deletedAt', 'is', null)
      .orderBy('id', 'asc')
      .execute();
    const { id, workspaceId, creatorId, title, createdAt, updatedAt } = chat;
    return { chat: { id, workspaceId, creatorId, title, createdAt, updatedAt }, messages };
  }

  async rename(user: User, workspace: Workspace, chatId: string, title: string) {
    await this.ownChat(user, workspace.id, chatId);
    const clean = cleanExcerpt(title).replace(/\s+/g, ' ');
    if (!clean) throw new BadRequestException('The title is empty');
    await this.db.updateTable('aiChats').set({ title: clean.slice(0, 80) }).where('id', '=', chatId).execute();
  }

  async remove(user: User, workspace: Workspace, chatId: string) {
    await this.ownChat(user, workspace.id, chatId);
    await this.db.deleteFrom('aiChats').where('id', '=', chatId).execute();
  }

  private async loadContextPage(user: User, workspace: Workspace, pageId: string): Promise<ContextPage | null> {
    let page: (Page & { textContent?: string | null }) | undefined;
    try {
      page = (await this.pageRepo.findById(pageId, { includeTextContent: true })) as any;
    } catch {
      page = undefined;
    }
    if (!page || page.deletedAt || page.workspaceId !== workspace.id) throw new NotFoundException('Page not found');
    const ability = await this.spaceAbility.createForUser(user, page.spaceId);
    if (ability.cannot(SpaceCaslAction.Read, SpaceCaslSubject.Page)) throw new ForbiddenException();
    if (!(await this.pagePermissionRepo.canUserAccessPage(user.id, page.id))) throw new ForbiddenException();
    const space = await this.db.selectFrom('spaces').select('slug').where('id', '=', page.spaceId).executeTakeFirst();
    return {
      id: page.id,
      slugId: page.slugId,
      title: page.title,
      icon: page.icon,
      spaceSlug: space?.slug ?? '',
      excerpt: (page.textContent ?? '').slice(0, CONTEXT_PAGE_CHARS),
    };
  }

  async findPages(user: User, workspace: Workspace, keywords: string[], skipIds: string[] = []): Promise<ContextPage[]> {
    const tsq = buildTsQuery(keywords);
    if (!tsq) return [];
    const query = sql`to_tsquery('english', f_unaccent(${tsq}))`;
    const candidates = await this.db
      .selectFrom('pages')
      .innerJoin('spaces', 'spaces.id', 'pages.spaceId')
      .select(['pages.id', 'pages.slugId', 'pages.title', 'pages.icon', 'spaces.slug as spaceSlug', sql<number>`ts_rank(pages.tsv, ${query})`.as('rank')])
      .where('pages.tsv', '@@', sql<string>`${query}`)
      .where('pages.deletedAt', 'is', null)
      .where('pages.workspaceId', '=', workspace.id)
      .where('pages.spaceId', 'in', this.spaceMemberRepo.getUserSpaceIdsQuery(user.id, { excludeArchived: true }))
      .$if(skipIds.length > 0, (qb) => qb.where('pages.id', 'not in', skipIds))
      .orderBy('rank', 'desc')
      .limit(CHAT_MAX_PAGES * 3)
      .execute();
    if (candidates.length === 0) return [];

    const accessible = new Set(
      await this.pagePermissionRepo.filterAccessiblePageIds({ pageIds: candidates.map((c) => c.id), userId: user.id }),
    );
    const top = candidates.filter((c) => accessible.has(c.id)).slice(0, CHAT_MAX_PAGES);
    if (top.length === 0) return [];

    const texts = await this.db
      .selectFrom('pages')
      .select([
        'id',
        sql<string>`left(coalesce(text_content, ''), ${sql.lit(INTRO_CHARS)})`.as('intro'),
        sql<string>`ts_headline('english', substring(coalesce(text_content, ''), 1, 100000), ${query},
          'MinWords=30, MaxWords=70, MaxFragments=3, FragmentDelimiter= ... ')`.as('fragments'),
      ])
      .where('id', 'in', top.map((t) => t.id))
      .execute();
    const byId = new Map(texts.map((t) => [t.id, t]));
    return top.map((page) => {
      const t = byId.get(page.id);
      // A shorter intro is already the whole page
      const parts = (t?.intro ?? '').length < INTRO_CHARS ? [t?.intro] : [t?.intro, t?.fragments];
      return {
        id: page.id,
        slugId: page.slugId,
        title: page.title,
        icon: page.icon,
        spaceSlug: page.spaceSlug,
        excerpt: parts.filter(Boolean).join('\n...\n'),
      };
    });
  }

  async prepareSend(user: User, workspace: Workspace, dto: SendChatDto) {
    const { cfg, pinned } = await this.ai.prepareChat(user, workspace);
    const question = dto.content.trim();
    if (!question) throw new BadRequestException('The question is empty');

    let chatId = dto.chatId;
    let history: HistoryMessage[] = [];
    let previousQuestion = '';
    if (chatId) {
      await this.ownChat(user, workspace.id, chatId);
      const rows = await this.db
        .selectFrom('aiChatMessages')
        .select(['role', 'content'])
        .where('chatId', '=', chatId)
        .where('deletedAt', 'is', null)
        .orderBy('id', 'desc')
        .limit(CHAT_MAX_MESSAGES_PER_CHAT + 1)
        .execute();
      if (rows.length >= CHAT_MAX_MESSAGES_PER_CHAT) {
        throw new BadRequestException('This chat is full, start a new one');
      }
      history = rows.reverse().map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content ?? '' }));
      previousQuestion = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';
    }

    const contextPage = dto.contextPageId ? await this.loadContextPage(user, workspace, dto.contextPageId) : null;

    const created = !chatId;
    if (!chatId) {
      const row = await this.db
        .insertInto('aiChats')
        .values({ workspaceId: workspace.id, creatorId: user.id, title: chatTitle(question) || null })
        .returning('id')
        .executeTakeFirstOrThrow();
      chatId = row.id;
    }
    await this.db
      .insertInto('aiChatMessages')
      .values({ chatId, workspaceId: workspace.id, userId: user.id, role: 'user', content: question })
      .execute();

    const finalChatId = chatId;
    const self = this;

    return async function* run(signal: AbortSignal): AsyncGenerator<ChatEvent> {
      if (created) yield { type: 'chat_created', chatId: finalChatId };

      let keywords = extractKeywords(question);
      if (keywords.length < 2 && previousQuestion) {
        keywords = [...new Set([...keywords, ...extractKeywords(previousQuestion)])].slice(0, 8);
      }
      const pages: ContextPage[] = [];
      if (contextPage) pages.push(contextPage);
      pages.push(...(await self.findPages(user, workspace, keywords, contextPage ? [contextPage.id] : [])));
      const { block, used } = buildPagesBlock(pages, CHAT_CONTEXT_CHARS);
      const sources = used.map(toSource);
      yield { type: 'sources', sources };

      self.ai.logUsed(workspace.id, {
        action: 'chat',
        inputChars: question.length,
        pages: used.length,
        withPage: !!contextPage,
        level: cfg.level,
      });

      let answer = '';
      const save = async (partial: boolean) => {
        if (!answer.trim()) return null;
        const row = await self.db
          .insertInto('aiChatMessages')
          .values({
            chatId: finalChatId,
            workspaceId: workspace.id,
            userId: user.id,
            role: 'assistant',
            content: answer,
            metadata: { sources, ...(partial ? { partial: true } : {}) } as any,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await self.db.updateTable('aiChats').set({ updatedAt: new Date() }).where('id', '=', finalChatId).execute();
        return row.id;
      };

      try {
        for await (const chunk of streamChat({
          baseUrl: cfg.baseUrl!,
          pinned: pinned!,
          apiKey: cfg.apiKey,
          model: cfg.model!,
          messages: buildChatMessages(question, block, history),
          maxOutputTokens: cfg.maxOutputTokens,
          timeoutMs: cfg.timeoutMs,
          disableThinking: cfg.disableThinking,
          signal,
        })) {
          answer += chunk;
          yield { type: 'content', text: chunk };
        }
      } catch (err) {
        await save(true).catch(() => undefined);
        throw err;
      }
      const messageId = await save(signal.aborted);
      if (messageId && !signal.aborted) yield { type: 'done', messageId };
    };
  }
}
