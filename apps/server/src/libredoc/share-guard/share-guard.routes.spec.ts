import 'reflect-metadata';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { ShareController } from '../../core/share/share.controller';
import { SearchController } from '../../core/search/search.controller';
import { AttachmentController } from '../../core/attachment/attachment.controller';
import { GUARDED_SHARE_ROUTES, matchGuardTarget } from './share-guard.util';

/**
 * Inventur der oeffentlichen Share-Routen im Kern. Kommt bei einem Docmost-Update eine neue oeffentliche Route
 * dazu, schlaegt dieser Test fehl und man muss entscheiden: Ablauf/Passwort erzwingen (in `share-guard.util.ts`
 * ergaenzen) oder bewusst ausnehmen (hier in IGNORED eintragen und in core-changes.md begruenden).
 */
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

describe('oeffentliche Share-Routen sind vom Schutz erfasst', () => {
  it('jede oeffentliche Route in ShareController und SearchController (share-*) steht in GUARDED_SHARE_ROUTES', () => {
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

  it('die Route fuer oeffentliche Dateien gibt es noch unter dem erwarteten Pfad', () => {
    const ids = routesOf(AttachmentController, '').map((r) => r.id);
    expect(ids).toContain('GET /files/public/:fileId/:fileName');
  });

  it('jede Route der Liste wird vom Guard erkannt', () => {
    for (const route of GUARDED_SHARE_ROUTES) {
      const [method, path] = route.split(' ');
      const concrete = '/api' + path.replace(':fileId', 'f').replace(':fileName', 'n');
      expect(matchGuardTarget(method, concrete, { shareId: 's', pageId: 'p' })).not.toBeNull();
    }
  });
});
