// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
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
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { extname } from 'node:path';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { ApiKeyScope } from '../../common/decorators/api-key-scope.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { FileInterceptor } from '../../common/interceptors/file.interceptor';
import { bufferMultipartFile } from '../../common/helpers/multipart.utils';
import { sanitizeFileName } from '../../common/helpers';
import { BaseService } from './base.service';
import { BaseCsvService } from './base-csv.service';
import { CSV_MAX_BYTES } from './base-csv';
import {
  BasePageDto,
  BasePeopleDto,
  ChangeOptionsDto,
  ConvertToBaseDto,
  ExportCsvDto,
  CreateBaseDto,
  CreatePropertyDto,
  CreateRowDto,
  CreateViewDto,
  DeleteRowsDto,
  MovePropertyDto,
  MoveRowDto,
  PropertyIdDto,
  UpdatePropertyDto,
  UpdateRowDto,
  UpdateViewDto,
  ViewIdDto,
} from './base.dto';

@UseGuards(JwtAuthGuard)
@Controller('bases')
export class BaseController {
  private readonly logger = new Logger(BaseController.name);

  constructor(
    private readonly bases: BaseService,
    private readonly csv: BaseCsvService,
  ) {}

  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('export-csv')
  async exportCsv(
    @AuthUser() user: User,
    @AuthWorkspace() ws: Workspace,
    @Body() dto: ExportCsvDto,
    @Res() res: FastifyReply,
  ) {
    const { title, csv } = await this.csv.exportCsv(user, ws.id, dto.pageId, dto.delimiter === 'comma' ? ',' : ';');
    const name = sanitizeFileName(title || 'base', { preserveSpaces: true }) + '.csv';
    res.headers({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(csv);
  }

  @RequireSessionAuth()
  @UseInterceptors(FileInterceptor)
  @HttpCode(HttpStatus.OK)
  @Post('import-csv')
  async importCsv(@Req() req: any, @AuthUser() user: User, @AuthWorkspace() ws: Workspace) {
    let file: any = null;
    try {
      file = await req.file({ limits: { fileSize: CSV_MAX_BYTES, fields: 4, files: 1 } });
    } catch (err: any) {
      this.logger.warn(err?.message);
      if (err?.statusCode === 413) throw new PayloadTooLargeException('The file is too large (limit 5 MB)');
    }
    if (!file) throw new BadRequestException('Failed to upload file');
    if (!['.csv', '.txt'].includes(extname(file.filename ?? '').toLowerCase())) {
      throw new BadRequestException('Only .csv files can be imported');
    }
    const field = (name: string) => {
      const v = file.fields?.[name]?.value;
      return typeof v === 'string' && v !== '' ? v : undefined;
    };
    let buffer: Buffer;
    try {
      buffer = await bufferMultipartFile(file);
    } catch (err: any) {
      if (err?.statusCode === 413) throw new PayloadTooLargeException('The file is too large (limit 5 MB)');
      throw err;
    }
    return this.csv.importCsv(user, ws.id, {
      buffer,
      fileName: file.filename,
      spaceId: field('spaceId'),
      parentPageId: field('parentPageId'),
      title: field('title'),
    });
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('create')
  create(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CreateBaseDto) {
    return this.bases.create(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('convert')
  convert(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: ConvertToBaseDto) {
    return this.bases.convert(user, ws.id, dto);
  }

  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('info')
  info(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: BasePageDto) {
    return this.bases.info(user, ws.id, dto.pageId);
  }

  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('people')
  people(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: BasePeopleDto) {
    return this.bases.people(user, ws.id, dto.pageId, dto.ids);
  }

  @ApiKeyScope('read')
  @HttpCode(HttpStatus.OK)
  @Post('rows')
  rows(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: BasePageDto) {
    return this.bases.rows(user, ws.id, dto.pageId);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('properties/create')
  createProperty(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CreatePropertyDto) {
    return this.bases.createProperty(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('properties/update')
  updateProperty(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: UpdatePropertyDto) {
    return this.bases.updateProperty(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('properties/options')
  changeOptions(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: ChangeOptionsDto) {
    return this.bases.changeOptions(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('properties/delete')
  deleteProperty(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: PropertyIdDto) {
    return this.bases.deleteProperty(user, ws.id, dto.pageId, dto.propertyId);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('properties/move')
  moveProperty(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: MovePropertyDto) {
    return this.bases.moveProperty(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('rows/create')
  createRow(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CreateRowDto) {
    return this.bases.createRow(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('rows/update')
  updateRow(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: UpdateRowDto) {
    return this.bases.updateRow(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('rows/delete')
  deleteRows(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: DeleteRowsDto) {
    return this.bases.deleteRows(user, ws.id, dto.pageId, dto.rowIds);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('rows/move')
  moveRow(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: MoveRowDto) {
    return this.bases.moveRow(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('views/create')
  createView(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: CreateViewDto) {
    return this.bases.createView(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('views/update')
  updateView(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: UpdateViewDto) {
    return this.bases.updateView(user, ws.id, dto);
  }

  @RequireSessionAuth()
  @HttpCode(HttpStatus.OK)
  @Post('views/delete')
  deleteView(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() dto: ViewIdDto) {
    return this.bases.deleteView(user, ws.id, dto.pageId, dto.viewId);
  }
}
