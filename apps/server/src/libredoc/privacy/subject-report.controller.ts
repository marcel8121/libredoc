// LibreDoc (AGPL-3.0).
import { Body, Controller, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { IsUUID } from 'class-validator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { SubjectReportService } from './subject-report.service';

export class SubjectReportDto {
  @IsUUID()
  userId: string;
}

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@Controller('privacy')
export class SubjectReportController {
  constructor(private readonly service: SubjectReportService) {}

  @HttpCode(HttpStatus.OK)
  @Post('subject-report')
  async subjectReport(
    @Body() dto: SubjectReportDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const report = await this.service.create(user, workspace, dto.userId);
    res.headers({
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
    });
    return report;
  }
}
