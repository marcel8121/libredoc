// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import { PagePermissionService } from './page-permission.service';
import {
  AddPagePermissionsDto,
  PagePermissionPageDto,
  PagePermissionTargetDto,
  UpdatePagePermissionRoleDto,
} from './page-permission.dto';

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@Controller('page-permissions')
export class PagePermissionController {
  constructor(private readonly service: PagePermissionService) {}

  @HttpCode(HttpStatus.OK)
  @Post('info')
  info(
    @Body() dto: PagePermissionPageDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.getInfo(dto.pageId, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('members')
  members(
    @Body() dto: PagePermissionPageDto,
    @Body() pagination: PaginationOptions,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.listMembers(dto.pageId, pagination, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('restrict')
  restrict(
    @Body() dto: PagePermissionPageDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.restrict(dto.pageId, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('unrestrict')
  unrestrict(
    @Body() dto: PagePermissionPageDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.unrestrict(dto.pageId, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('add')
  add(
    @Body() dto: AddPagePermissionsDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.addMembers(dto, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('remove')
  remove(
    @Body() dto: PagePermissionTargetDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.removeMember(dto, user, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('role')
  role(
    @Body() dto: UpdatePagePermissionRoleDto,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.service.updateRole(dto, user, workspace.id);
  }
}
