import { describe, expect, it } from 'vitest';
import { parseReturnTo } from './return-to';

const url = new URL('https://food.example.test/auth/google/callback');

describe('parseReturnTo', () => {
  it('keeps the consent page and its query', () => {
    const path = '/authorize?client_id=https%3A%2F%2Fclient.example.test&state=abc';
    expect(parseReturnTo(path, url)).toBe(path);
  });

  it('rejects anything else', () => {
    for (const value of [
      undefined,
      '',
      '/',
      '/authorize',
      '/authorizeX?a=1',
      '/settings?next=/authorize?',
      '//evil.example.test/authorize?a=1',
      'https://evil.example.test/authorize?a=1'
    ]) {
      expect(parseReturnTo(value, url)).toBeNull();
    }
  });

  it('ignores values too long for a cookie', () => {
    expect(parseReturnTo(`/authorize?state=${'a'.repeat(4000)}`, url)).toBeNull();
  });
});
