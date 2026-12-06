// Demo mode walks the same steps as the real server and keeps the same rules.
import { describe, expect, it, vi } from 'vitest';
import { memorySecretStore } from '../native/secure';
import { createApi } from './client';
import { createDemoHttp } from './demo';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  CapacitorHttp: {},
  registerPlugin: () => ({}),
}));

function demoApi() {
  const store = memorySecretStore();
  const api = createApi({
    baseUrl: 'https://demo.invalid',
    http: createDemoHttp(store),
    store,
    device: async () => ({
      installId: '7d1f6f1e-8a3b-4a52-9d0e-2b8f7c6a5e41',
      platform: 'android',
    }),
  });
  return { api, store };
}

describe('demo mode', () => {
  it('signs in with any details and walks through onboarding', async () => {
    const { api } = demoApi();
    expect((await api.signIn({ email: 'asha@example.test', password: 'x' })).ok).toBe(true);
    const before = await api.me();
    expect(before.ok && before.data.onboarded).toBe(false);
    const config = await api.onboardingConfig();
    if (!config.ok) throw new Error('no config');
    const done = await api.completeOnboarding({
      startingCapitalPaise: config.data.capital.defaultPaise,
      disclosureVersion: config.data.disclosure.version,
      acceptDisclosure: true,
    });
    expect(done.ok).toBe(true);
    const after = await api.me();
    expect(after.ok && after.data.paperAccount?.capitalPaise).toBe(
      config.data.capital.defaultPaise,
    );
  });

  it('keeps the real rules: capital range, and no token in the data connection', async () => {
    const { api } = demoApi();
    await api.signIn({ email: 'asha@example.test', password: 'x' });
    const config = await api.onboardingConfig();
    if (!config.ok) throw new Error('no config');
    const tooMuch = await api.completeOnboarding({
      startingCapitalPaise: config.data.capital.maxPaise * 2,
      disclosureVersion: config.data.disclosure.version,
      acceptDisclosure: true,
    });
    expect(tooMuch.ok).toBe(false);
    const withToken = await api.saveConnection({
      source: 'primary',
      expiresOn: '2027-12-06',
      ...({ token: 'secret' } as object),
    });
    expect(withToken.ok).toBe(false);
    expect((await api.saveConnection({ source: 'primary', expiresOn: '2027-12-06' })).ok).toBe(
      true,
    );
  });

  it('deleting the demo account forgets it', async () => {
    const { api } = demoApi();
    await api.signIn({ email: 'asha@example.test', password: 'x' });
    expect((await api.deleteAccount({ confirm: 'DELETE' })).ok).toBe(true);
    expect((await api.me()).ok).toBe(false);
  });
});
