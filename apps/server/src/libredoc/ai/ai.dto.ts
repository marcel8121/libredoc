// LibreDoc (AGPL-3.0).
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AI_ACTIONS, AI_LANGUAGES, AiAction } from './ai-prompts';
import { MAX_INPUT_CHARS, MAX_PROMPT_CHARS } from './ai-config';

export class AiGenerateDto {
  @IsIn(AI_ACTIONS as unknown as string[])
  action: AiAction;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_INPUT_CHARS)
  text?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PROMPT_CHARS)
  prompt?: string;

  @IsOptional()
  @IsIn(AI_LANGUAGES as unknown as string[])
  language?: string;
}

export class UpdateAiSettingsDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  chat?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notice?: string;
}
