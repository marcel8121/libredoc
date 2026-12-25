// LibreDoc (AGPL-3.0).
import { Transform } from 'class-transformer';
import { isIP } from 'node:net';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
} from 'class-validator';

const HOSTNAME = /^(?=.{1,253}$)[a-z0-9]([a-z0-9_-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9_-]{0,61}[a-z0-9])?)*\.?$/i;
const NO_CONTROL = /^[^\u0000-\u001f\u007f\u2028\u2029]*$/;

const IsHost = () =>
  ValidateBy({
    name: 'isHost',
    validator: {
      validate: (v) => typeof v === 'string' && (isIP(v) !== 0 || HOSTNAME.test(v)),
      defaultMessage: () => 'Enter only the server name or IP address, without protocol or port',
    },
  });

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const MAIL_ENCRYPTIONS = ['starttls', 'tls'] as const;
export type MailEncryption = (typeof MAIL_ENCRYPTIONS)[number];

export class UpdateMailSettingsDto {
  @Transform(trim)
  @IsHost()
  host: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  port: number;

  @IsIn(MAIL_ENCRYPTIONS as unknown as string[])
  encryption: MailEncryption;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(254)
  @Matches(NO_CONTROL, { message: 'The user name must not contain control characters' })
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(NO_CONTROL, { message: 'The password must not contain control characters' })
  password?: string;

  @Transform(trim)
  @IsEmail({ require_tld: false }, { message: 'The sender address is not a valid e-mail address' })
  @Matches(NO_CONTROL, { message: 'The sender address must not contain control characters' })
  @MaxLength(254)
  fromAddress: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[^\u0000-\u001f\u007f\u2028\u2029"\\<>]*$/, {
    message: 'The sender name must not contain line breaks, quotes, backslashes or angle brackets',
  })
  fromName?: string;
}
