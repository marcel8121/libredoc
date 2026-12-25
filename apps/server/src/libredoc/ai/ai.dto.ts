import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, IsUrl, Matches, MaxLength } from 'class-validator';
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

export const AI_SERVICE_TYPES = ['ollama', 'openai-compatible'] as const;
export type AiServiceType = (typeof AI_SERVICE_TYPES)[number];

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const NO_CONTROL = /^[^\u0000-\u001f\u007f\u2028\u2029]*$/;

export class UpdateAiConnectionDto {
  @IsIn(AI_SERVICE_TYPES as unknown as string[])
  serviceType: AiServiceType;

  @Transform(trim)
  @IsUrl(
    {
      protocols: ['http', 'https'],
      require_protocol: true,
      require_tld: false,
      allow_underscores: true,
      disallow_auth: true,
      allow_query_components: false,
      allow_fragments: false,
    },
    { message: 'Enter an address starting with http:// or https://, without user name or query' },
  )
  @MaxLength(500)
  url: string;

  @Transform(trim)
  @IsString()
  @Matches(/^[^\s\u0000-\u001f\u007f]+$/, { message: 'Enter the model name without spaces' })
  @MaxLength(200)
  model: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[^\s\u0000-\u001f\u007f]*$/, { message: 'Enter the chat model name without spaces' })
  @MaxLength(200)
  chatModel?: string;

  @IsOptional()
  @IsString()
  @Matches(NO_CONTROL, { message: 'The access key must not contain control characters' })
  @MaxLength(500)
  apiKey?: string;

  @IsOptional()
  @IsBoolean()
  removeApiKey?: boolean;

  @IsBoolean()
  allowExternal: boolean;
}
