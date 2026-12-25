// LibreDoc (AGPL-3.0).
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { mergeMap } from 'rxjs';
import { ShareGuardService } from './share-guard.service';

const LISTS: Record<string, 'pageTree' | 'items'> = {
  '/api/shares/tree': 'pageTree',
  '/api/search/share-search': 'items',
};

type ListedPage = { id: string; parentPageId?: string | null };

export function withoutLocked<T extends ListedPage>(pages: T[], locked: Set<string>): T[] {
  const hidden = new Set(locked);
  let size: number;
  do {
    size = hidden.size;
    for (const p of pages) {
      if (p.parentPageId && hidden.has(p.parentPageId)) hidden.add(p.id);
    }
  } while (hidden.size > size);
  return pages.filter((p) => !hidden.has(p.id));
}

/** Hides subpages with a protected link of their own from the tree and search of an open link. */
@Injectable()
export class ShareGuardInterceptor implements NestInterceptor {
  constructor(private readonly guard: ShareGuardService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    const key = LISTS[String(req.routeOptions?.url ?? '').replace(/\/+$/, '')];
    if (!key) return next.handle();
    return next.handle().pipe(
      mergeMap(async (body: any) => {
        const holder = body?.data ?? body;
        const pages: ListedPage[] = holder?.[key];
        if (!Array.isArray(pages) || pages.length === 0) return body;
        const locked = await this.guard.lockedPageIds(
          pages.map((p) => p.id),
          req.raw?.workspaceId ?? req.raw?.workspace?.id,
          req.cookies,
        );
        if (locked.size > 0) holder[key] = withoutLocked(pages, locked);
        return body;
      }),
    );
  }
}
