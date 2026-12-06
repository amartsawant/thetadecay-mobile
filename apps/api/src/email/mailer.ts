// Sends account emails (verification, password reset) over SMTP. Locally SMTP goes to the
// Mailpit container (open http://localhost:8025 to read mail); on staging, any SMTP provider
// such as Resend works by changing SMTP_URL, so no provider SDK is needed.
// Never log the message body: it carries one-time links.
import nodemailer from 'nodemailer';

export type MailMessage = { to: string; subject: string; text: string };
export type Mailer = (message: MailMessage) => Promise<void>;

export function smtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);
  return async (message) => {
    await transport.sendMail({ from, ...message });
  };
}

/** Keeps messages in memory. For tests only. */
export function memoryMailer(): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  const mailer = async (message: MailMessage): Promise<void> => {
    sent.push(message);
  };
  return Object.assign(mailer, { sent });
}
