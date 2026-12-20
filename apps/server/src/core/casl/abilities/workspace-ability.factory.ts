import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AbilityBuilder,
  createMongoAbility,
  MongoAbility,
} from '@casl/ability';
import { User, Workspace } from '@docmost/db/types/entity.types';
import {
  IWorkspaceAbility,
  WorkspaceCaslAction,
  WorkspaceCaslSubject,
} from '../interfaces/workspace-ability.type';
import {
  Permission,
  permissionsOf,
} from '../../../libredoc/roles/role-store';

@Injectable()
export default class WorkspaceAbilityFactory {
  createForUser(user: User, workspace: Workspace) {
    if (!user?.role) {
      throw new NotFoundException('Workspace permissions not found');
    }
    return buildWorkspaceAbility(
      permissionsOf({
        id: user.id,
        role: user.role,
        workspaceId: user.workspaceId ?? workspace?.id,
      }),
    );
  }
}

function buildWorkspaceAbility(permissions: Permission[]) {
  const has = (p: Permission) => permissions.includes(p);
  const { can, build } = new AbilityBuilder<MongoAbility<IWorkspaceAbility>>(
    createMongoAbility,
  );

  // Grundrechte jedes Mitglieds (wie die eingebaute Member-Rolle in Docmost)
  can(WorkspaceCaslAction.Read, WorkspaceCaslSubject.Settings);
  can(WorkspaceCaslAction.Read, WorkspaceCaslSubject.Member);
  can(WorkspaceCaslAction.Read, WorkspaceCaslSubject.Space);
  can(WorkspaceCaslAction.Read, WorkspaceCaslSubject.Group);
  can(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Attachment);
  can(WorkspaceCaslAction.Create, WorkspaceCaslSubject.API);

  if (has('settings')) can(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Settings);
  if (has('members')) can(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Member);
  if (has('spaces')) can(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Space);
  if (has('groups')) can(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Group);
  if (has('api')) can(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.API);
  if (has('audit')) can(WorkspaceCaslAction.Manage, WorkspaceCaslSubject.Audit);

  return build();
}
