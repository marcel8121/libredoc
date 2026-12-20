// LibreDoc (AGPL-3.0).
import { Type } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { MAX_CHECKLIST_TITLE, MAX_COMMENT_CHARS, MAX_ITEM_CHARS } from './card.util';

export class CardDto {
  @IsUUID()
  pageId: string;

  @IsUUID()
  rowId: string;
}

export class CreateCommentDto extends CardDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_COMMENT_CHARS)
  content: string;
}

export class UpdateCommentDto {
  @IsUUID()
  pageId: string;

  @IsUUID()
  commentId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_COMMENT_CHARS)
  content: string;
}

export class CommentIdDto {
  @IsUUID()
  pageId: string;

  @IsUUID()
  commentId: string;
}

export class CreateChecklistDto extends CardDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_CHECKLIST_TITLE)
  title?: string;
}

export class NewItemDto {
  @IsString()
  @MaxLength(MAX_ITEM_CHARS * 2)
  text: string;
}

export class ItemChangeDto {
  @IsString()
  @MaxLength(40)
  id: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_ITEM_CHARS * 2)
  text?: string;

  @IsOptional()
  @IsBoolean()
  done?: boolean;
}

export class UpdateChecklistDto {
  @IsUUID()
  pageId: string;

  @IsUUID()
  checklistId: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_CHECKLIST_TITLE)
  title?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => NewItemDto)
  addItem?: NewItemDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ItemChangeDto)
  updateItem?: ItemChangeDto;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  deleteItemId?: string;
}

export class ChecklistIdDto {
  @IsUUID()
  pageId: string;

  @IsUUID()
  checklistId: string;
}

export class FileIdDto {
  @IsUUID()
  pageId: string;

  @IsUUID()
  attachmentId: string;
}
