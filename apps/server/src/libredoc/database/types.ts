// LibreDoc (AGPL-3.0).
import { Kysely } from 'kysely';
import { Generated, Timestamp } from '@docmost/db/types/db';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { DB } from '@docmost/db/types/db';

export interface LibredocRoles {
  id: Generated<string>;
  workspaceId: string;
  key: string;
  name: string;
  description: string | null;
  position: Generated<number>;
  permissions: Generated<unknown>;
  isSystem: Generated<boolean>;
  createdAt: Generated<Timestamp>;
  updatedAt: Generated<Timestamp>;
}

export interface LibredocGroupRoles {
  groupId: string;
  workspaceId: string;
  roleKey: string;
  createdAt: Generated<Timestamp>;
}

export interface LibredocShareSettings {
  shareId: string;
  workspaceId: string;
  expiresAt: Timestamp | null;
  passwordHash: string | null;
  createdAt: Generated<Timestamp>;
  updatedAt: Generated<Timestamp>;
}

export interface LibredocBaseRowComments {
  id: Generated<string>;
  workspaceId: string;
  pageId: string;
  rowId: string;
  creatorId: string | null;
  content: string;
  createdAt: Generated<Timestamp>;
  updatedAt: Generated<Timestamp>;
}

export interface LibredocBaseRowChecklists {
  id: Generated<string>;
  workspaceId: string;
  pageId: string;
  rowId: string;
  creatorId: string | null;
  title: string;
  items: unknown;
  createdAt: Generated<Timestamp>;
  updatedAt: Generated<Timestamp>;
}

export interface LibredocBaseRowAttachments {
  id: Generated<string>;
  workspaceId: string;
  pageId: string;
  rowId: string;
  attachmentId: string;
  creatorId: string | null;
  createdAt: Generated<Timestamp>;
}

export interface LibredocTables {
  libredocRoles: LibredocRoles;
  libredocGroupRoles: LibredocGroupRoles;
  libredocShareSettings: LibredocShareSettings;
  libredocBaseRowComments: LibredocBaseRowComments;
  libredocBaseRowChecklists: LibredocBaseRowChecklists;
  libredocBaseRowAttachments: LibredocBaseRowAttachments;
}

export type LibredocDB = Kysely<
  LibredocTables &
    Pick<DB, 'users' | 'groups' | 'groupUsers' | 'workspaceInvitations' | 'shares' | 'baseRows' | 'attachments'>
>;

export const libredocDb = (db: KyselyDB | any): LibredocDB =>
  db as unknown as LibredocDB;
