import { profileLinksSchema, publicLinks, saveProfileRequestSchema } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { handleProblem, profileTextProblem } from './profiles';

describe('profile rules', () => {
  it('reserves names and refuses names that look like Optiq', () => {
    expect(handleProblem('support')).toMatch(/reserved/);
    expect(handleProblem('optiq_fan')).toMatch(/Optiq/);
    expect(handleProblem('asha_trades')).toBeNull();
    // Whole words only, so ordinary names are not caught by a short blocked word.
    expect(profileTextProblem({ displayName: 'Brandi', bio: '' })).toBeNull();
    expect(profileTextProblem({ displayName: 'Asha', bio: 'what the fuck' })).not.toBeNull();
  });

  it('takes handles, never addresses, and builds the link itself', () => {
    expect(profileLinksSchema.safeParse({ x: 'https://x.com/a' }).success).toBe(false);
    expect(profileLinksSchema.safeParse({ website: 'a' }).success).toBe(false);
    const links = profileLinksSchema.parse({ instagram: '@asha.rao', telegram: 'asha_rao' });
    expect(publicLinks(links).map((l) => l.url)).toEqual([
      'https://www.instagram.com/asha.rao',
      'https://t.me/asha_rao',
    ]);
  });

  it('lower-cases a handle and refuses anything outside the pattern', () => {
    const base = {
      displayName: 'A',
      bio: '',
      links: {},
      sections: { links: true, heatmap: true, strategies: true, published: true },
      isPublic: false,
    };
    expect(saveProfileRequestSchema.parse({ ...base, handle: 'Asha_1' }).handle).toBe('asha_1');
    expect(saveProfileRequestSchema.safeParse({ ...base, handle: 'as' }).success).toBe(false);
    expect(saveProfileRequestSchema.safeParse({ ...base, handle: 'a-b-c' }).success).toBe(false);
  });
});
