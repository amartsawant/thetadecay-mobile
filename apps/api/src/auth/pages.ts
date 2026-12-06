// The few plain web pages that email links open in a browser: confirm the email address, and
// choose a new password. They have no scripts and allow no outside content.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { isAPIError } from 'better-auth/api';
import { allowed, forwardHeaders } from './guard';
import type { Auth } from './auth';
import type { RateLimiter } from './rate-limit';

export const EMAIL_CONFIRMED_PATH = '/v1/auth/email-confirmed';
export const NEW_PASSWORD_PATH = '/v1/auth/new-password';

const newPasswordForm = z.object({
  token: z.string().min(1).max(512),
  newPassword: z.string().min(10).max(128),
});

export function authPages(
  app: FastifyInstance,
  deps: { auth: Auth; limiter: RateLimiter; apiUrl: string },
): void {
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: 4096 },
    (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
  );

  // The email links themselves. The library checks the token and redirects to a page below.
  const passThrough = async (url: string, reply: FastifyReply) => {
    const response = await deps.auth.handler(new Request(new URL(url, deps.apiUrl)));
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      return reply.redirect(location, 302);
    }
    return page(reply, 400, 'This link did not work', 'Ask for a new link in the Optiq app.');
  };
  app.get('/v1/auth/verify-email', async (request, reply) => passThrough(request.url, reply));
  app.get('/v1/auth/reset-password/:token', async (request, reply) =>
    passThrough(request.url, reply),
  );

  app.get(EMAIL_CONFIRMED_PATH, async (request, reply) => {
    const failed = 'error' in (request.query as Record<string, unknown>);
    return failed
      ? page(
          reply,
          400,
          'This link did not work',
          'It may have expired. Sign in on the Optiq app to get a new one.',
        )
      : page(reply, 200, 'Email confirmed', 'Go back to the Optiq app and sign in.');
  });

  app.get(NEW_PASSWORD_PATH, async (request, reply) => {
    const token = (request.query as Record<string, unknown>).token;
    if (typeof token !== 'string' || token.length === 0 || token.length > 512) {
      return page(reply, 400, 'This link did not work', 'Ask for a new link in the Optiq app.');
    }
    return page(
      reply,
      200,
      'Choose a new password',
      'Use at least 10 characters.',
      `<form method="post" action="${NEW_PASSWORD_PATH}">
        <input type="hidden" name="token" value="${escapeHtml(token)}">
        <label>New password <input type="password" name="newPassword" minlength="10" maxlength="128" required autocomplete="new-password"></label>
        <button type="submit">Save password</button>
      </form>`,
    );
  });

  app.post(NEW_PASSWORD_PATH, async (request, reply) => {
    if (!(await allowed(deps, request, reply, 'reset-password', undefined))) return reply;
    const form = newPasswordForm.safeParse(request.body);
    if (!form.success) {
      return page(
        reply,
        400,
        'That did not work',
        'Use a password of 10 to 128 characters and try the link again.',
      );
    }
    try {
      await deps.auth.api.resetPassword({
        body: { token: form.data.token, newPassword: form.data.newPassword },
        headers: forwardHeaders(request),
      });
    } catch (err) {
      if (!isAPIError(err)) throw err;
      return page(
        reply,
        400,
        'This link did not work',
        'It may have expired. Ask for a new link in the Optiq app.',
      );
    }
    return page(
      reply,
      200,
      'Password saved',
      'Go back to the Optiq app and sign in with your new password.',
    );
  });
}

function page(reply: FastifyReply, status: number, title: string, text: string, body = '') {
  return reply
    .code(status)
    .header('content-type', 'text/html; charset=utf-8')
    .header(
      'content-security-policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    )
    .header('cache-control', 'no-store').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${escapeHtml(title)} · Optiq</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#14181f}
label{display:block;margin:1rem 0}input{display:block;width:100%;padding:.6rem;margin-top:.4rem;font:inherit}
button{padding:.7rem 1.2rem;font:inherit;border:0;border-radius:.5rem;background:#1f5eff;color:#fff}</style>
</head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${body}</body></html>`);
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
