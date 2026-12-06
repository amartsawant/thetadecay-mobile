// The text of account emails. Plain text keeps them readable everywhere and easy to test.
import type { MailMessage } from './mailer';

export function verificationEmail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: 'Confirm your email for Optiq',
    text: [
      `Hi ${name},`,
      '',
      'Open this link to confirm your email, then go back to the Optiq app and sign in:',
      url,
      '',
      'The link works for one hour. If you did not sign up for Optiq, ignore this email.',
    ].join('\n'),
  };
}

export function resetPasswordEmail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: 'Reset your Optiq password',
    text: [
      `Hi ${name},`,
      '',
      'Open this link to choose a new password:',
      url,
      '',
      'The link works for one hour. If you did not ask for this, ignore this email; your password stays the same.',
    ].join('\n'),
  };
}
