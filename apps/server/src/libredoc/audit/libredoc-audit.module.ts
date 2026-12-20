// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Global, Module } from '@nestjs/common';
import { AUDIT_SERVICE } from '../../integrations/audit/audit.service';
import { LibredocAuditService } from './libredoc-audit.service';
import { AuditLogController } from './audit-log.controller';

@Global()
@Module({
  controllers: [AuditLogController],
  providers: [
    LibredocAuditService,
    { provide: AUDIT_SERVICE, useExisting: LibredocAuditService },
  ],
  exports: [AUDIT_SERVICE, LibredocAuditService],
})
export class LibredocAuditModule {}
