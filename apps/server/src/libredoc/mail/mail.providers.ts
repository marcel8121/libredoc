// LibreDoc (AGPL-3.0).
import { Provider } from '@nestjs/common';
import { MAIL_DRIVER_TOKEN } from '../../integrations/mail/mail.constants';
import { SystemSettingsStore } from '../system-settings/system-settings.store';
import { ConfigurableMailDriver } from './configurable-mail.driver';
import { MailConfigService } from './mail-config.service';

export const libredocMailProviders: Provider[] = [
  SystemSettingsStore,
  MailConfigService,
  { provide: MAIL_DRIVER_TOKEN, useClass: ConfigurableMailDriver },
];
