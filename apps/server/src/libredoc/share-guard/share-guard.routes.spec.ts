import 'reflect-metadata';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { ShareController } from '../../core/share/share.controller';
import { SearchController } from '../../core/search/search.controller';
import { AttachmentController } from '../../core/attachment/attachment.controller';
import { GUARDED_SHARE_ROUTES, matchGuardTarget } from './share-guard.util';

const IGNORED_PUBLIC: string[] = [];

function routesOf(controller: any, prefix: string) {
  const out: { id: string; isPublic: boolean }[] = [];
  for (const name of Object.getOwnPropertyNames(controller.prototype)) {
    const handler = controller.prototype[name];
    if (typeof handler !== 'function' || name === 'constructor') continue;
    const path = Reflect.getMetadata(PATH_METADATA, handler);
    const method = Reflect.getMetadata(METHOD_METADATA, handler);
    if (path === undefined || method === undefined) continue;
    const paths: string[] = Array.isArray(path) ? path : [path];
    for (const p of paths) {
      const full = `/${prefix}/${p}`.replace(/\/+/g, '/').replace(/\/$/, '');
      out.push({
        id: `${RequestMethod[method]} ${full}`,
        isPublic: !!Reflect.getMetadata(IS_PUBLIC_KEY, handler),
      });
    }
  }
  return out;
}

describe('public share routes are covered by the guard', () => {
  it('every public route in ShareController and SearchController (share-*) is listed in GUARDED_SHARE_ROUTES', () => {
    const publicRoutes = [
      ...routesOf(ShareController, 'shares'),
      ...routesOf(SearchController, 'search'),
    ].filter((r) => r.isPublic && /share/.test(r.id));
    expect(publicRoutes.length).toBeGreaterThan(0);
    const unknown = publicRoutes
      .map((r) => r.id)
      .filter((id) => !(GUARDED_SHARE_ROUTES as readonly string[]).includes(id) && !IGNORED_PUBLIC.includes(id));
    expect(unknown).toEqual([]);
  });

  it('the public file route still exists at the expected path', () => {
    const ids = routesOf(AttachmentController, '').map((r) => r.id);
    expect(ids).toContain('GET /files/public/:fileId/:fileName');
  });

  it('every route in the list is recognised by the guard', () => {
    for (const route of GUARDED_SHARE_ROUTES) {
      const [method, path] = route.split(' ');
      expect(matchGuardTarget(method, '/api' + path, { shareId: 's', pageId: 'p' }, { fileId: 'f' })).not.toBeNull();
    }
  });
});
