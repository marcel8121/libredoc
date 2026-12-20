// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import {
  ALL_NAMED_THROTTLERS_SKIPPED,
  AUTH_THROTTLER,
} from '../../integrations/throttle/throttler-names';
import { AnnouncementService } from './announcement.service';
import {
  AnnouncementIdDto,
  ArchiveAnnouncementDto,
  CreateAnnouncementDto,
  ListAnnouncementsDto,
  UpdateAnnouncementDto,
} from './announcement.dto';

const PUBLIC_THROTTLE = { [AUTH_THROTTLER]: { limit: 120, ttl: 60_000 } };

@SkipThrottle({ ...ALL_NAMED_THROTTLERS_SKIPPED, [AUTH_THROTTLER]: false })
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@RequireSessionAuth()
@Controller('announcements')
export class AnnouncementController {
  constructor(private readonly announcements: AnnouncementService) {}

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('current')
  current(@AuthWorkspace() workspace: Workspace) {
    return this.announcements.current(workspace.id, true);
  }

  @Public()
  @Throttle(PUBLIC_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('public')
  publicCurrent(@Req() req: any) {
    return this.announcements.current(req.raw?.workspaceId ?? null, false);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post()
  list(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: ListAnnouncementsDto) {
    return this.announcements.list(user, workspace, dto.archived === true);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('create')
  create(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: CreateAnnouncementDto) {
    return this.announcements.create(user, workspace, dto);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('update')
  update(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: UpdateAnnouncementDto) {
    return this.announcements.update(user, workspace, dto);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('archive')
  archive(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: ArchiveAnnouncementDto) {
    return this.announcements.archive(user, workspace, dto.announcementId, dto.archived);
  }

  @SkipThrottle({ [AUTH_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @Post('delete')
  async remove(@AuthUser() user: User, @AuthWorkspace() workspace: Workspace, @Body() dto: AnnouncementIdDto) {
    await this.announcements.remove(user, workspace, dto.announcementId);
    return { ok: true };
  }
}
