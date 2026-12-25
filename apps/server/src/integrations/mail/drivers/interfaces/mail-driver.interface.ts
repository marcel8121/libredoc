import { MailMessage } from '../../interfaces/mail.message';

export type MailSender = { address: string; name: string }; // LibreDoc

export interface MailDriver {
  getSender?(): Promise<MailSender | null>; // LibreDoc
  sendMail(message: MailMessage): Promise<void>;
}
