import { describe, expect, it } from 'vitest';
import { corsOriginAllowed } from './cors.js';

const prod = { NODE_ENV: 'production', AUTH_WEB_ORIGIN: 'https://admin.about-us.cm', CORS_ORIGINS: 'https://staging.about-us.cm/ , bad' };

describe('corsOriginAllowed', () => {
  it('accepte le portail web et les origines configurées', () => {
    expect(corsOriginAllowed('https://admin.about-us.cm', prod)).toBe(true);
    expect(corsOriginAllowed('https://staging.about-us.cm', prod)).toBe(true);
  });

  it('refuse toute autre origine en production, y compris localhost et null', () => {
    expect(corsOriginAllowed('https://evil.example', prod)).toBe(false);
    expect(corsOriginAllowed('http://localhost:4200', prod)).toBe(false);
    expect(corsOriginAllowed('null', prod)).toBe(false);
  });

  it('accepte localhost en développement et les requêtes sans Origin', () => {
    expect(corsOriginAllowed('http://localhost:5173', { NODE_ENV: 'development' })).toBe(true);
    expect(corsOriginAllowed('http://localhost.evil.example', { NODE_ENV: 'development' })).toBe(false);
    expect(corsOriginAllowed(undefined, prod)).toBe(true);
  });
});
