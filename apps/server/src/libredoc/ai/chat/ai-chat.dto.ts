// LibreDoc (AGPL-3.0).
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CHAT_QUESTION_MAX, CHAT_TITLE_MAX } from './ai-chat-context';

export class ChatIdDto {
  @IsUUID()
  chatId: string;
}

export class ListChatsDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class UpdateChatDto extends ChatIdDto {
  @IsString()
  @MinLength(1)
  @MaxLength(CHAT_TITLE_MAX)
  title: string;
}

export class SendChatDto {
  @IsOptional()
  @IsUUID()
  chatId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(CHAT_QUESTION_MAX)
  content: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  contextPageId?: string;
}
