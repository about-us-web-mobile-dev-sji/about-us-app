import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { trustProxySetting } from './trust-proxy.js';

describe('trustProxySetting', () => {
  it('ne fait confiance à aucun proxy par défaut', () => {
    expect(trustProxySetting(undefined)).toBe(false);
    expect(trustProxySetting('')).toBe(false);
    expect(trustProxySetting('0')).toBe(false);
  });

  it('accepte un nombre de proxys et refuse le reste', () => {
    expect(trustProxySetting('2')).toBe(2);
    expect(() => trustProxySetting('true')).toThrow();
    expect(() => trustProxySetting('-1')).toThrow();
  });

  it('avec deux proxys, req.ip est l’adresse du client vue par le premier proxy', async () => {
    const app = express();
    app.set('trust proxy', trustProxySetting('2'));
    app.get('/', (req, res) => {
      res.send(req.ip);
    });
    // client -> Vercel (ajoute 203.0.113.7) -> Render (ajoute l'IP de Vercel) -> API
    const res = await request(app).get('/').set('X-Forwarded-For', '203.0.113.7, 198.51.100.1');
    expect(res.text).toBe('203.0.113.7');
  });
});
