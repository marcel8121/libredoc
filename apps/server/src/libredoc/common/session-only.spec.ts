import 'reflect-metadata';

// openid-client ist ein reines ESM-Paket; für die Metadaten-Prüfung wird es nicht gebraucht.
jest.mock('openid-client', () => ({}));

import { GUARDS_METADATA } from '@nestjs/common/constants';
import { REQUIRE_SESSION_AUTH_KEY } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ApiKeyController } from '../api-key/api-key.controller';
import { AuditLogController } from '../audit/audit-log.controller';
import { LdapController } from '../ldap/ldap.controller';
import { LoginGuardController } from '../login-guard/login-guard.controller';
import { MfaController } from '../mfa/mfa.controller';
import { PagePermissionController } from '../page-permission/page-permission.controller';
import { RoleController } from '../roles/role.controller';
import { SecuritySettingsController } from '../security/security-settings.controller';
import { SsoController } from '../sso/sso.controller';
import { AiController } from '../ai/ai.controller';
import { AnnouncementController } from '../announcement/announcement.controller';
import { SessionAdminController } from '../session/session-admin.controller';
import { MailSettingsController } from '../mail/mail-settings.controller';
import { SubjectReportController } from '../privacy/subject-report.controller';
import { ShareGuardController } from '../share-guard/share-guard.controller';

/**
 * Härtung: Alle Verwaltungsendpunkte (mit JwtAuthGuard) verlangen eine echte Sitzung, keinen API-Schlüssel.
 * Wer einen neuen Endpunkt in diesen Controllern anlegt, bekommt hier einen Fehler, wenn @RequireSessionAuth() fehlt.
 */
const CONTROLLERS: any[] = [
  ApiKeyController,
  AuditLogController,
  LdapController,
  LoginGuardController,
  MfaController,
  PagePermissionController,
  RoleController,
  SecuritySettingsController,
  SsoController,
  ShareGuardController,
  AnnouncementController,
  AiController,
  SessionAdminController,
  SubjectReportController,
  MailSettingsController,
];

const usesJwtGuard = (guards: any[] | undefined) =>
  (guards ?? []).includes(JwtAuthGuard);

describe('Verwaltungsendpunkte sind nur mit Sitzung erreichbar', () => {
  for (const controller of CONTROLLERS) {
    it(controller.name, () => {
      const classGuards = Reflect.getMetadata(GUARDS_METADATA, controller);
      const classSession = !!Reflect.getMetadata(REQUIRE_SESSION_AUTH_KEY, controller);
      const missing: string[] = [];
      let checked = 0;

      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        if (name === 'constructor') continue;
        const handler = controller.prototype[name];
        if (typeof handler !== 'function' || !Reflect.getMetadata('path', handler)) continue;
        const guarded =
          usesJwtGuard(classGuards) ||
          usesJwtGuard(Reflect.getMetadata(GUARDS_METADATA, handler));
        if (!guarded) continue;
        checked++;
        const session =
          classSession || !!Reflect.getMetadata(REQUIRE_SESSION_AUTH_KEY, handler);
        if (!session) missing.push(name);
      }

      expect(checked).toBeGreaterThan(0);
      expect(missing).toEqual([]);
    });
  }
});
