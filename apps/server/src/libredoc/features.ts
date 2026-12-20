// LibreDoc (AGPL-3.0).
import { Feature } from '../common/features';

export const LIBREDOC_FEATURES: ReadonlySet<string> = new Set<string>([
  Feature.SECURITY_SETTINGS,
  Feature.MFA,
  Feature.AUDIT_LOGS,
  Feature.API_KEYS,
  Feature.PERSONAL_SPACES,
  Feature.SSO_CUSTOM,
  Feature.PAGE_PERMISSIONS,
  Feature.EXPORT_CONTROLS,
  Feature.VIEWER_COMMENTS,
  Feature.SHARING_CONTROLS,
  Feature.RETENTION,
  Feature.DOCX_EXPORT,
  Feature.ANNOUNCEMENTS,
  Feature.BASES,
  Feature.AI,
]);

export const LIBREDOC_TIER = 'free';
