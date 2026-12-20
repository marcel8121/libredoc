// LibreDoc (AGPL-3.0).
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ShareRepo } from '@docmost/db/repos/share/share.repo';
import { ShareGuardService, ProtectedShare } from './share-guard.service';
import { GuardTarget, matchGuardTarget } from './share-guard.util';

@Injectable()
export class ShareGuardGuard implements CanActivate {
  private readonly logger = new Logger(ShareGuardGuard.name);

  constructor(
    private readonly guard: ShareGuardService,
    private readonly shareRepo: ShareRepo,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest();
    const target = matchGuardTarget(
      req.method,
      String(req.url ?? ''),
      req.body,
    );
    if (!target) return true;

    const workspaceId: string | undefined = req.raw?.workspaceId ?? req.raw?.workspace?.id;
    if (!workspaceId) return true;

    const shares = await this.protectedSharesOf(target, workspaceId);
    if (shares) this.guard.assertAccess(shares, req.cookies);

    if (target.kind === 'share' && target.filterReferences) {
      await this.filterTranscludedSources(req, workspaceId);
    }
    return true;
  }

  private async protectedSharesOf(
    target: GuardTarget,
    workspaceId: string,
  ): Promise<ProtectedShare[] | null> {
    switch (target.kind) {
      case 'page': {
        if (target.pageId) {
          return this.guard.findProtectedSharesFor(target.pageId, workspaceId);
        }
        return target.shareId
          ? this.byShare(target.shareId, workspaceId)
          : null;
      }
      case 'share':
        return this.byShare(target.shareId, workspaceId);
      case 'file': {
        const pageId = await this.guard.pageIdOfAttachment(target.fileId, workspaceId);
        return pageId
          ? this.guard.findProtectedSharesFor(pageId, workspaceId)
          : null;
      }
    }
  }

  private async byShare(shareRef: string, workspaceId: string) {
    const share = await this.shareRepo.findById(shareRef);
    if (!share || share.workspaceId !== workspaceId) {
      return null;
    }
    return this.guard.findProtectedSharesFor(share.pageId, workspaceId);
  }

  private async filterTranscludedSources(req: any, workspaceId: string) {
    const refs = req.body?.references;
    if (!Array.isArray(refs)) return;
    const allowed = new Map<string, boolean>();
    const kept: any[] = [];
    for (const ref of refs) {
      const id = ref?.sourcePageId;
      if (typeof id !== 'string') {
        kept.push(ref);
        continue;
      }
      if (!allowed.has(id)) {
        try {
          const shares = await this.guard.findProtectedSharesFor(id, workspaceId);
          this.guard.assertAccess(shares, req.cookies);
          allowed.set(id, true);
        } catch {
          allowed.set(id, false);
        }
      }
      if (allowed.get(id)) kept.push(ref);
    }
    req.body.references = kept;
  }
}
