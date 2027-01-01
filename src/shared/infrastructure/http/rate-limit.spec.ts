import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { registerBodyParsers } from './body-limits.js';
import { RateLimit, RateLimitExceededException, RateLimitGuard } from './rate-limit.js';

class Login {
  @RateLimit({ limit: 2, windowMs: 60_000 })
  login() {}
  free() {}
}

function context(handler: 'login' | 'free', req: object): ExecutionContext {
  const headers: Record<string, string> = {};
  return {
    getHandler: () => Login.prototype[handler],
    getClass: () => Login,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ setHeader: (k: string, v: string) => (headers[k] = v) }) }),
  } as unknown as ExecutionContext;
}

describe('RateLimitGuard', () => {
  it('refuse au-delà de la limite puis rouvre à la fenêtre suivante', () => {
    let now = 0;
    const guard = new RateLimitGuard(new Reflector(), () => now);
    const req = { ip: '1.2.3.4' };

    expect(guard.canActivate(context('login', req))).toBe(true);
    expect(guard.canActivate(context('login', req))).toBe(true);
    expect(() => guard.canActivate(context('login', req))).toThrow(RateLimitExceededException);
    // Une autre IP a son propre compteur.
    expect(guard.canActivate(context('login', { ip: '5.6.7.8' }))).toBe(true);

    now = 60_001;
    expect(guard.canActivate(context('login', req))).toBe(true);
  });

  it('compte par utilisateur connecté et ignore les routes sans limite', () => {
    const guard = new RateLimitGuard(new Reflector(), () => 0);
    for (let i = 0; i < 5; i++) expect(guard.canActivate(context('free', { ip: 'x' }))).toBe(true);
    guard.canActivate(context('login', { ip: 'same', auth: { subjectId: 'a' } }));
    guard.canActivate(context('login', { ip: 'same', auth: { subjectId: 'a' } }));
    expect(guard.canActivate(context('login', { ip: 'same', auth: { subjectId: 'b' } }))).toBe(true);
  });

  it('renvoie un code 429 lisible par le client', () => {
    const error = new RateLimitExceededException(30);
    expect(error.statusCode).toBe(429);
    expect(error.code).toBe('RATE_LIMITED');
  });
});

describe('registerBodyParsers', () => {
  const app = express();
  registerBodyParsers(app);
  app.post('/*path', (req, res) => res.json({ size: JSON.stringify(req.body).length }));
  const big = { data: 'x'.repeat(2 * 1024 * 1024) };

  it('accepte un gros corps sur l’import local', async () => {
    await request(app).post('/mediatheque/import-local').send(big).expect(200);
    await request(app).post('/mediatheque/123/replace').send(big).expect(200);
  });

  it('refuse un gros corps ailleurs', async () => {
    await request(app).post('/chat').send(big).expect(413);
  });
});
