// LibreDoc (AGPL-3.0).
import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { UserSessionRepo } from '@docmost/db/repos/session/user-session.repo';
import { WsService } from '../../ws/ws.service';
import { CollabAccessService } from '../../collaboration/services/collab-access.service';
import { AUDIT_SERVICE, IAuditService } from '../../integrations/audit/audit.service';
import { AuditResource } from '../../common/events/audit-events';
import { canActOnUser, hasPermission } from '../roles/role-store';
import { LibredocAuditEvent, asAuditEvent } from '../audit/libredoc-audit-events';

@Injectable()
export class SessionAdminService {
  constructor(
    private readonly userRepo: UserRepo,
    private readonly userSessionRepo: UserSessionRepo,
    private readonly wsService: WsService,
    private readonly collabAccess: CollabAccessService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
  ) {}

  async revokeAllOf(actor: User, workspace: Workspace, userId: string, reason = 'admin') {
    if (!hasPermission(actor, 'members')) throw new ForbiddenException();
    const target = await this.userRepo.findById(userId, workspace.id);
    if (!target || target.deletedAt) throw new NotFoundException('User not found');
    if (target.id === actor.id) {
      throw new ForbiddenException('Use "Sign out" or the session list in your own account for your own sessions');
    }
    if (!canActOnUser(actor, target)) {
      throw new ForbiddenException(
        'You cannot end the sessions of a user with a role equal to or above your own',
      );
    }
    const before = await this.userSessionRepo.findActiveByUser(target.id, workspace.id);
    await this.revokeSessionsOf(target.id, workspace.id);
    this.auditService.log({
      event: asAuditEvent(LibredocAuditEvent.USER_SESSIONS_REVOKED),
      resourceType: AuditResource.USER,
      resourceId: target.id,
      metadata: { revokedBy: actor.id, sessions: before.length, reason },
    });
    return { revoked: before.length };
  }

  async revokeSessionsOf(userId: string, workspaceId: string) {
    await this.userSessionRepo.revokeByUserId(userId, workspaceId);
    this.wsService.disconnectUser(userId);
    await this.collabAccess.recheckAccess({ userIds: [userId] });
  }
}
