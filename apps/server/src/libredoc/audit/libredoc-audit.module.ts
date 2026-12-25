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
