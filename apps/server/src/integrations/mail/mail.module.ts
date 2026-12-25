import { DynamicModule, Global, Module } from '@nestjs/common';
import { mailDriverConfigProvider } from './providers/mail.provider';
import { libredocMailProviders } from '../../libredoc/mail/mail.providers'; // LibreDoc
import { MailConfigService } from '../../libredoc/mail/mail-config.service'; // LibreDoc
import { MailModuleOptions } from './interfaces';
import { MailService } from './mail.service';
import { EmailProcessor } from './processors/email.processor';

@Global()
@Module({
  providers: [EmailProcessor],
})
export class MailModule {
  static forRootAsync(options: MailModuleOptions): DynamicModule {
    return {
      module: MailModule,
      imports: options.imports || [],
      providers: [mailDriverConfigProvider, ...libredocMailProviders, MailService], // LibreDoc
      exports: [MailService, MailConfigService], // LibreDoc
    };
  }
}
