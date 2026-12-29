import { describe, expect, it } from 'vitest';
import { isForbiddenCrossSiteRequest } from './csrf';

const APP = 'https://food.example.test';

function forbidden(method: string, path: string, headers: Record<string, string> = {}): boolean {
  const url = new URL(path, APP);
  return isForbiddenCrossSiteRequest(new Request(url, { method, headers }), url);
}

describe('isForbiddenCrossSiteRequest', () => {
  it('allows safe methods from anywhere', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(forbidden(method, '/', { origin: 'https://evil.example.test' })).toBe(false);
    }
  });

  it('allows same-origin changes', () => {
    expect(forbidden('POST', '/authorize', { origin: APP })).toBe(false);
  });

  it('rejects other, null or missing origins whatever the content type', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(forbidden(method, '/api/tracker/batches', { 'content-type': 'application/json' })).toBe(true);
      expect(forbidden(method, '/authorize', { origin: 'null' })).toBe(true);
      expect(forbidden(method, '/logout', { origin: 'https://evil.example.test' })).toBe(true);
    }
  });

  it('exempts the MCP protocol endpoints', () => {
    expect(forbidden('POST', '/mcp')).toBe(false);
    expect(forbidden('POST', '/oauth/token', { origin: 'https://client.example.test' })).toBe(false);
  });
});
