// Structured JSON logging options for Fastify (pino). Secrets are redacted by path, and
// request URLs are logged without their query string or token path segments, because email
// links (verification, password reset) carry one-time tokens there.
import { logRedactPaths } from '@optiq/shared';
import type { FastifyServerOptions } from 'fastify';

export function safeUrl(url: string): string {
  const path = url.split('?')[0] ?? '';
  const masked = path.replace(/^(\/v1\/auth\/reset-password\/)[^/]+/, '$1[redacted]');
  return url.includes('?') ? `${masked}?[redacted]` : masked;
}

type RawRequest = { method?: string; url?: string; ip?: string };

export function loggerOptions(level: string): FastifyServerOptions['logger'] {
  return {
    level,
    base: { service: 'api' },
    redact: { paths: [...logRedactPaths], censor: '[redacted]' },
    serializers: {
      req: (req: RawRequest) => ({ method: req.method, url: safeUrl(req.url ?? ''), ip: req.ip }),
    },
  };
}
