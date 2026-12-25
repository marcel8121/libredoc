// LibreDoc (AGPL-3.0).
import {
  AuditEventType,
  AuditResourceType,
} from '../../common/events/audit-events';

export const LibredocAuditEvent = {
  ROLE_CREATED: 'role.created',
  ROLE_UPDATED: 'role.updated',
  ROLE_DELETED: 'role.deleted',
  USER_UNLOCKED: 'user.login_unlocked',
  USER_LOCKED: 'user.login_locked',
  USER_SESSIONS_REVOKED: 'user.sessions_revoked',
  USER_SESSION_IDLE_EXPIRED: 'user.session_idle_expired',
  PRIVACY_REPORT_CREATED: 'user.privacy_report_created',
  MAIL_TEST_SENT: 'workspace.mail_test_sent',
  MAIL_SETTINGS_UPDATED: 'workspace.mail_settings_updated',
  AUDIT_LOG_VIEWED: 'audit.viewed',
  SSO_PROVIDER_TESTED: 'sso.provider_tested',
  AI_USED: 'ai.used',
  AI_SETTINGS_UPDATED: 'ai.settings_updated',
  AI_TESTED: 'ai.tested',
  BASE_CREATED: 'base.created',
  BASE_PROPERTY_CREATED: 'base.property_created',
  BASE_PROPERTY_UPDATED: 'base.property_updated',
  BASE_PROPERTY_DELETED: 'base.property_deleted',
  BASE_VIEW_CREATED: 'base.view_created',
  BASE_VIEW_UPDATED: 'base.view_updated',
  BASE_VIEW_DELETED: 'base.view_deleted',
  BASE_ROWS_DELETED: 'base.rows_deleted',
  BASE_EXPORTED: 'base.exported',
  BASE_COMMENT_CREATED: 'base.comment_created',
  BASE_COMMENT_DELETED: 'base.comment_deleted',
  BASE_FILE_ADDED: 'base.file_added',
  BASE_FILE_REMOVED: 'base.file_removed',
} as const;

export const LibredocAuditResource = {
  ROLE: 'role',
  AI: 'ai',
} as const;

export const asAuditEvent = (e: string) => e as AuditEventType;
export const asAuditResource = (r: string) => r as AuditResourceType;
