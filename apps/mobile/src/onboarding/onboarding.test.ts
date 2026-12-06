import { describe, expect, it } from 'vitest';
import { formatRupees, parseRupees } from './money';
import { stageFor } from './stage';

const base = {
  signedIn: true,
  onboarded: true,
  connected: true,
  connectSkipped: false,
  notificationsAsked: true,
};

describe('stageFor', () => {
  it('walks a new user through the steps in order', () => {
    expect(stageFor({ ...base, signedIn: false })).toBe('welcome');
    expect(stageFor({ ...base, onboarded: false, connected: false })).toBe('disclosure');
    expect(stageFor({ ...base, connected: false })).toBe('connect');
    expect(
      stageFor({ ...base, connected: false, connectSkipped: true, notificationsAsked: false }),
    ).toBe('notifications');
    expect(stageFor(base)).toBe('app');
  });
});

describe('rupees', () => {
  it('formats in the Indian way and parses what people type', () => {
    expect(formatRupees(5_00_000_00)).toBe('₹5,00,000');
    expect(parseRupees('₹ 5,00,000')).toBe(5_00_000_00);
    expect(parseRupees('12.5')).toBeNull();
    expect(parseRupees('')).toBeNull();
  });
});
