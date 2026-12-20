// LibreDoc (AGPL-3.0).
import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  PayloadTooLargeException,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import * as bytes from 'bytes';
import { validate as isValidUUID } from 'uuid';
import { FileInterceptor } from '../../../common/interceptors/file.interceptor';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { PageAccessService } from '../../../core/page/page-access/page-access.service';
import { BaseService } from '../base.service';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import {
  ALL_NAMED_THROTTLERS_SKIPPED,
  BASE_CARD_UPLOAD_THROTTLER,
  BASE_CARD_WRITE_THROTTLER,
} from '../../../integrations/throttle/throttler-names';
import { UserThrottlerGuard } from '../../../integrations/throttle/user-throttler.guard';
import { AuthUser } from '../../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../../common/decorators/auth-workspace.decorator';
import { ApiKeyScope } from '../../../common/decorators/api-key-scope.decorator';
import { RequireSessionAuth } from '../../../common/decorators/require-session-auth.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { BasePageDto } from '../base.dto';
import { BaseCardService } from './card.service';
import { BaseChecklistService } from './checklist.service';
import { CardFilesService } from './card-files.service';
import {
  CardDto,
  ChecklistIdDto,
  FileIdDto,
  CommentIdDto,
  CreateChecklistDto,
  CreateCommentDto,
  UpdateChecklistDto,
  UpdateCommentDto,
} from './card.dto';

@SkipThrottle({ ...ALL_NAMED_THROTTLERS_SKIPPED, [BASE_CARD_WRITE_THROTTLER]: false, [BASE_CARD_UPLOAD_THROTTLER]: false })
@UseGuards(JwtAuthGuard, UserThrottlerGuard)
@Controller('bases/cards')
export class BaseCardController {
  constructor(
    private readonly cards: BaseCardService,
    private readonly checklists: BaseChecklistService,
    private readonly files: CardFilesService,
    private readonly bases: BaseService,
    private readonly pageAccess: PageAccessService,
    private readonly env: EnvironmentService,
  ) {}

  private readonly logger = new Logger(BaseCardController.name);

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('summary')
  summary(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: BasePageDto) {
    return this.cards.summary(user, ws.id, dto.pageId);
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('comments')
  comments(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CardDto) {
    return this.cards.listComments(user, ws.id, dto.pageId, dto.rowId);
  }

  @SkipThrottle({ [BASE_CARD_UPLOAD_THROTTLER]: true })
  @Throttle({ [BASE_CARD_WRITE_THROTTLER]: { limit: 120, ttl: 60_000 } })
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('comments/create')
  createComment(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CreateCommentDto) {
    return this.cards.createComment(user, ws.id, dto.pageId, dto.rowId, dto.content);
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('comments/update')
  updateComment(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: UpdateCommentDto) {
    return this.cards.updateComment(user, ws.id, dto.pageId, dto.commentId, dto.content);
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('comments/delete')
  deleteComment(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CommentIdDto) {
    return this.cards.deleteComment(user, ws.id, dto.pageId, dto.commentId);
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('checklists')
  checklistsOf(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CardDto) {
    return this.checklists.list(user, ws.id, dto.pageId, dto.rowId);
  }

  @SkipThrottle({ [BASE_CARD_UPLOAD_THROTTLER]: true })
  @Throttle({ [BASE_CARD_WRITE_THROTTLER]: { limit: 120, ttl: 60_000 } })
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('checklists/create')
  createChecklist(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CreateChecklistDto) {
    return this.checklists.create(user, ws.id, dto.pageId, dto.rowId, dto.title);
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('checklists/update')
  updateChecklist(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: UpdateChecklistDto) {
    return this.checklists.update(user, ws.id, dto.pageId, dto.checklistId, {
      title: dto.title,
      addItem: dto.addItem,
      updateItem: dto.updateItem,
      deleteItemId: dto.deleteItemId,
    });
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('checklists/delete')
  deleteChecklist(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: ChecklistIdDto) {
    return this.checklists.remove(user, ws.id, dto.pageId, dto.checklistId);
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('files')
  async filesOf(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CardDto) {
    const page = await this.cards.readableRow(user, ws.id, dto.pageId, dto.rowId);
    return this.files.list(page.id, dto.rowId);
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true })
  @Throttle({ [BASE_CARD_UPLOAD_THROTTLER]: { limit: 60, ttl: 60_000 } })
  @RequireSessionAuth()
  @UseInterceptors(FileInterceptor)
  @HttpCode(HttpStatus.OK)
  @Post('files/upload')
  async uploadFile(@Req() req: any, @AuthUser() user: User, @AuthWorkspace() ws: Workspace) {
    const limit = this.env.getFileUploadSizeLimit();
    let file: any = null;
    try {
      file = await req.file({ limits: { fileSize: bytes(limit), fields: 4, files: 1 } });
    } catch (err: any) {
      this.logger.warn(err?.message);
      if (err?.statusCode === 413) throw new PayloadTooLargeException(`File too large. Exceeds the ${limit} limit`);
    }
    if (!file) throw new BadRequestException('Failed to upload file');
    const field = (name: string) => {
      const v = file.fields?.[name]?.value;
      return typeof v === 'string' ? v : undefined;
    };
    const pageId = field('pageId');
    const rowId = field('rowId');
    if (!pageId || !rowId || !isValidUUID(pageId) || !isValidUUID(rowId)) throw new BadRequestException('Invalid card');
    const page = await this.cards.editableRow(user, ws.id, pageId, rowId);
    try {
      return await this.files.add({ file, user, workspace: ws, page, rowId });
    } catch (err: any) {
      if (err?.statusCode === 413) throw new PayloadTooLargeException(`File too large. Exceeds the ${limit} limit`);
      if (err?.getStatus) throw err;
      this.logger.error(err?.message ?? err);
      throw new BadRequestException('Error processing file upload.');
    }
  }

  @SkipThrottle({ [BASE_CARD_WRITE_THROTTLER]: true, [BASE_CARD_UPLOAD_THROTTLER]: true })
  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('files/delete')
  async deleteFile(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: FileIdDto) {
    const page = await this.bases.findBasePage(ws.id, dto.pageId);
    return this.files.remove(user, page, dto.attachmentId);
  }
}
