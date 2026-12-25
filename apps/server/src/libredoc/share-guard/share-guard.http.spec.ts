import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ShareRepo } from '@docmost/db/repos/share/share.repo';
import { ShareGuardGuard } from './share-guard.guard';
import { ShareGuardInterceptor } from './share-guard.interceptor';
import { ShareGuardService } from './share-guard.service';

const PAGES = [
  { id: 'root', parentPageId: null },
  { id: 'open', parentPageId: 'root' },
  { id: 'locked', parentPageId: 'root' },
  { id: 'below', parentPageId: 'locked' },
];

@Controller()
class FakeCore {
  @Post('shares/info') info() { return { secret: true }; }
  @Post('shares/page-info') pageInfo() { return { secret: true }; }
  @Post('shares/tree') tree() { return { pageTree: PAGES }; }
  @Post('search/share-search') search() { return { items: PAGES }; }
  @Get('files/public/:fileId/:fileName') file() { return 'secret'; }
}

describe('share guard behind the real router', () => {
  let app: INestApplication & NestFastifyApplication;
  let locked: boolean;

  beforeAll(async () => {
    const guard = {
      findProtectedSharesFor: async () => [{ shareId: 's' }],
      pageIdOfAttachment: async () => 'page',
      assertAccess: () => {
        if (locked) throw new Error('locked');
      },
      lockedPageIds: async () => new Set(['locked']),
    };
    const module = await Test.createTestingModule({
      controllers: [FakeCore],
      providers: [
        { provide: ShareGuardService, useValue: guard },
        { provide: ShareRepo, useValue: { findById: async () => ({ pageId: 'page', workspaceId: 'w' }) } },
        { provide: APP_GUARD, useClass: ShareGuardGuard },
        { provide: APP_INTERCEPTOR, useClass: ShareGuardInterceptor },
      ],
    }).compile();
    app = module.createNestApplication(
      new FastifyAdapter({
        routerOptions: { ignoreTrailingSlash: true, ignoreDuplicateSlashes: true },
      } as any),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    app.getHttpAdapter().getInstance().addHook('preHandler', (req: any, _res: any, done: any) => {
      req.raw.workspaceId = 'w';
      done();
    });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(() => app.close());

  it.each([
    '/api/shares/info',
    '/api/shares/info/',
    '/api/shares/inf%6F',
    '/api//shares/info',
    '/api/%73hares/info',
    '/api/shares/page-inf%6f',
    '/api/shares/tre%65',
    '/api/search/share-searc%68',
  ])('blocks POST %s without the password', async (url) => {
    locked = true;
    const res = await app.inject({ method: 'POST', url, payload: { shareId: 's', pageId: 'p' } });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret');
  });

  it.each(['/api/files/public/a/b.png', '/api/files/%70ublic/a/b.png', '/api/files//public/a/b.png'])(
    'blocks GET %s without the password',
    async (url) => {
      locked = true;
      expect((await app.inject({ method: 'GET', url })).body).not.toContain('secret');
    },
  );

  it('hides protected subpages and everything below them', async () => {
    locked = false;
    const tree = await app.inject({ method: 'POST', url: '/api/shares/tree', payload: { shareId: 's' } });
    expect(tree.json().pageTree.map((p: any) => p.id)).toEqual(['root', 'open']);
    const search = await app.inject({ method: 'POST', url: '/api/search/share-search', payload: { shareId: 's' } });
    expect(search.json().items.map((p: any) => p.id)).toEqual(['root', 'open']);
  });
});
