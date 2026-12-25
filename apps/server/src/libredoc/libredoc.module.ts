// LibreDoc (AGPL-3.0).
import { Module } from '@nestjs/common';
import { StorageCheckService } from './storage-check/storage-check.service';
import { SecuritySettingsController } from './security/security-settings.controller';
import { RoleController } from './roles/role.controller';
import { RoleService } from './roles/role.service';
import { MfaController } from './mfa/mfa.controller';
import { MfaService } from './mfa/mfa.service';
import { LoginGuardController } from './login-guard/login-guard.controller';
import { LoginGuardService } from './login-guard/login-guard.service';
import { ApiKeyController } from './api-key/api-key.controller';
import { ApiKeyService } from './api-key/api-key.service';
import { PersonalSpaceController } from './personal-space/personal-space.controller';
import { PersonalSpaceService } from './personal-space/personal-space.service';
import { SpaceModule } from '../core/space/space.module';
import { GroupModule } from '../core/group/group.module';
import { AuthModule } from '../core/auth/auth.module';
import { LdapController } from './ldap/ldap.controller';
import { LdapService } from './ldap/ldap.service';
import { GroupSyncService } from './directory/group-sync.service';
import { SsoController } from './sso/sso.controller';
import { SsoAuthService } from './sso/sso-auth.service';
import { SsoProviderService } from './sso/sso-provider.service';
import { PagePermissionController } from './page-permission/page-permission.controller';
import { PagePermissionService } from './page-permission/page-permission.service';
import { SessionModule } from '../core/session/session.module';
import { TokenModule } from '../core/auth/token.module';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ShareModule } from '../core/share/share.module';
import { PageModule } from '../core/page/page.module';
import { ShareGuardController } from './share-guard/share-guard.controller';
import { ShareGuardService } from './share-guard/share-guard.service';
import { ShareGuardGuard } from './share-guard/share-guard.guard';
import { ShareGuardInterceptor } from './share-guard/share-guard.interceptor';
import { AnnouncementController } from './announcement/announcement.controller';
import { AnnouncementService } from './announcement/announcement.service';
import { SessionAdminController } from './session/session-admin.controller';
import { SessionAdminService } from './session/session-admin.service';
import { BaseController } from './base/base.controller';
import { BaseService } from './base/base.service';
import { BaseCardController } from './base/card/card.controller';
import { BaseCardService } from './base/card/card.service';
import { BaseChecklistService } from './base/card/checklist.service';
import { CardFilesService } from './base/card/card-files.service';
import { AttachmentModule } from '../core/attachment/attachment.module';
import { BaseCsvService } from './base/base-csv.service';
import { BaseFormulaRefreshService } from './base/base-formula-refresh.service';
import { AiController } from './ai/ai.controller';
import { AiService } from './ai/ai.service';
import { SystemSettingsStore } from './system-settings/system-settings.store';
import { AiChatController } from './ai/chat/ai-chat.controller';
import { AiChatService } from './ai/chat/ai-chat.service';
import { MailSettingsController } from './mail/mail-settings.controller';
import { MailSettingsService } from './mail/mail-settings.service';
import { SubjectReportController } from './privacy/subject-report.controller';
import { SubjectReportService } from './privacy/subject-report.service';
import { DocxExportController } from './docx-export/docx-export.controller';
import { DocxExportService } from './docx-export/docx-export.service';
import { SecretRotationService } from './secret-rotation/secret-rotation.service';
import { UpdateCheckController } from './update-check/update-check.controller';
import { UpdateCheckService } from './update-check/update-check.service';

@Module({
  imports: [SessionModule, TokenModule, SpaceModule, GroupModule, AuthModule, ShareModule, PageModule, AttachmentModule],
  controllers: [
    SecuritySettingsController,
    RoleController,
    MfaController,
    LoginGuardController,
    ApiKeyController,
    PersonalSpaceController,
    LdapController,
    SsoController,
    PagePermissionController,
    ShareGuardController,
    DocxExportController,
    AiController,
    AiChatController,
    AnnouncementController,
    SessionAdminController,
    SubjectReportController,
    MailSettingsController,
    BaseController,
    BaseCardController,
    UpdateCheckController,
  ],
  providers: [
    StorageCheckService,
    SecretRotationService,
    RoleService,
    MfaService,
    LoginGuardService,
    ApiKeyService,
    PersonalSpaceService,
    LdapService,
    GroupSyncService,
    SsoAuthService,
    SsoProviderService,
    PagePermissionService,
    ShareGuardService,
    DocxExportService,
    SystemSettingsStore,
    AiService,
    AiChatService,
    AnnouncementService,
    SessionAdminService,
    SubjectReportService,
    MailSettingsService,
    BaseService,
    BaseCardService,
    BaseChecklistService,
    CardFilesService,
    BaseCsvService,
    BaseFormulaRefreshService,
    UpdateCheckService,
    { provide: APP_GUARD, useClass: ShareGuardGuard },
    { provide: APP_INTERCEPTOR, useClass: ShareGuardInterceptor },
  ],
})
export class LibredocModule {}
