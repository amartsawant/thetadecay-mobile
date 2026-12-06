import { describe, expect, it } from 'vitest';
import { readEnv } from './env';

const valid = {
  DATABASE_URL: 'postgres://optiq:optiq@localhost:5432/optiq',
  AUTH_SECRET: 'dev-only-0123456789abcdef0123456789abcdef',
};

describe('readEnv', () => {
  it('applies defaults', () => {
    const env = readEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined();
  });

  it('names the missing setting without printing any values', () => {
    const bad = { AUTH_SECRET: 'hunter2-hunter2-hunter2-hunter2-hunter2' };
    expect(() => readEnv(bad)).toThrow(/DATABASE_URL/);
    expect(() => readEnv(bad)).not.toThrow(/hunter2/);
  });

  it('needs both Google settings or neither', () => {
    expect(() => readEnv({ ...valid, GOOGLE_CLIENT_ID: 'id' })).toThrow(/GOOGLE_CLIENT_ID/);
    expect(
      readEnv({ ...valid, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' }).GOOGLE_CLIENT_ID,
    ).toBeUndefined();
  });

  it('refuses the development secret and plain http in production', () => {
    const prod = { ...valid, NODE_ENV: 'production', API_URL: 'https://api.example.test' };
    expect(() => readEnv(prod)).toThrow(/AUTH_SECRET/);
    const secret = 'a-real-secret-0123456789abcdef0123456789';
    expect(() => readEnv({ ...prod, AUTH_SECRET: secret, API_URL: 'http://x.test' })).toThrow(
      /API_URL/,
    );
    expect(readEnv({ ...prod, AUTH_SECRET: secret }).NODE_ENV).toBe('production');
  });
});
